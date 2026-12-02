package fr.kuuro.opeldash

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothGattServer
import android.bluetooth.BluetoothGattServerCallback
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.io.ByteArrayOutputStream
import java.util.UUID

data class IosNotification(
    val uid: Int,
    val app: String,
    /** Identifiant de l'appli iPhone (ex. net.whatsapp.WhatsApp), pour retrouver son logo. */
    val appId: String = "",
    val title: String,
    val message: String,
    val receivedAt: Long,
    /** Appel entrant (catégorie ANCS « IncomingCall ») : décrochable et refusable depuis la tablette. */
    val isCall: Boolean = false,
    val canAnswer: Boolean = false,
    val canDecline: Boolean = false,
)

/**
 * Notifications de l'iPhone via ANCS (Apple Notification Center Service), le protocole des montres connectées.
 *
 * Fonctionnement : la tablette se signale en BLE comme accessoire qui veut les notifications.
 * Sur l'iPhone : Réglages > Bluetooth > toucher la tablette > Associer > Autoriser les notifications.
 * Ensuite l'iPhone se reconnecte tout seul à chaque démarrage.
 *
 * EXPÉRIMENTAL : à valider sur la tablette, le comportement BLE varie selon les constructeurs.
 */
@SuppressLint("MissingPermission")
class AncsClient(private val context: Context) {

    private val manager = context.getSystemService(BluetoothManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val prefs = context.getSharedPreferences("opeldash_iphone", Context.MODE_PRIVATE)
    private var receiverRegistered = false
    private var connectStartedAt = 0L
    /** Lien Bluetooth établi avec l'iPhone (même si les notifications ne sont pas encore ouvertes). */
    private var linkUp = false
    private var directAttempt = false

    private var server: BluetoothGattServer? = null
    private var gatt: BluetoothGatt? = null
    private val ops = ArrayDeque<() -> Unit>()
    private var busy = false
    private val dataBuffer = ByteArrayOutputStream()

    private val _connected = MutableStateFlow(false)
    val connected: StateFlow<Boolean> = _connected

    /** Où en est la connexion, en clair, pour l'afficher sur la carte iPhone. */
    private val _status = MutableStateFlow("Démarrage…")
    val status: StateFlow<String> = _status

    private val _latest = MutableStateFlow<IosNotification?>(null)
    val latest: StateFlow<IosNotification?> = _latest

    /** Appel entrant en cours de sonnerie, null sinon. */
    private val _call = MutableStateFlow<IosNotification?>(null)
    val call: StateFlow<IosNotification?> = _call

    /** Catégorie et actions possibles de chaque notification, en attendant ses détails. */
    private val pending = HashMap<Int, Pair<Int, Int>>()

    /** Nom Bluetooth de la tablette, à choisir dans Réglages > Bluetooth sur l'iPhone. */
    val tabletName: String?
        get() = try { manager?.adapter?.name } catch (_: SecurityException) { null }

    /** Démarre l'écoute. Sans effet si elle tourne déjà ; à rappeler si le Bluetooth était éteint. */
    fun start() {
        registerReceiver()
        if (server != null) return
        if (Build.VERSION.SDK_INT < 31) { _status.value = "Android 12 minimum requis"; return }
        val mgr = manager ?: return
        val adapter = mgr.adapter ?: run { _status.value = "Pas de Bluetooth sur cet appareil"; return }
        if (!adapter.isEnabled) { _status.value = "Bluetooth de la tablette éteint"; return }
        try {
            server = mgr.openGattServer(context, serverCallback)
            advertise()
        } catch (_: SecurityException) {
        }
    }

    /** Se signale à l'iPhone comme accessoire qui veut ses notifications. Relancé après chaque déconnexion. */
    private fun advertise() {
        try {
            val advertiser = manager?.adapter?.bluetoothLeAdvertiser ?: return
            advertiser.stopAdvertising(advertiseCallback)
            val settings = AdvertiseSettings.Builder()
                .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
                .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_MEDIUM)
                .setConnectable(true)
                .setTimeout(0)
                .build()
            val data = AdvertiseData.Builder()
                .addServiceSolicitationUuid(ParcelUuid(ANCS_SERVICE))
                .build()
            // Le nom de la tablette passe dans la réponse de scan (trop long pour le paquet principal).
            val scanResponse = AdvertiseData.Builder().setIncludeDeviceName(true).build()
            advertiser.startAdvertising(settings, data, scanResponse, advertiseCallback)
        } catch (_: SecurityException) {
        }
    }

    fun stop() {
        teardown()
        if (receiverRegistered) {
            runCatching { context.unregisterReceiver(bluetoothReceiver) }
            receiverRegistered = false
        }
    }

    /** Coupe tout (annonce, lien avec l'iPhone, serveur) sans oublier l'iPhone associé. */
    private fun teardown() {
        try {
            manager?.adapter?.bluetoothLeAdvertiser?.stopAdvertising(advertiseCallback)
            gatt?.disconnect()
            gatt?.close()
            server?.close()
        } catch (_: SecurityException) {
        } catch (_: Exception) {
        }
        gatt = null
        server = null
        linkUp = false
        ops.clear()
        busy = false
        dataBuffer.reset()
        _connected.value = false
        _call.value = null
    }

    /** Reconnexion complète (bouton « Reconnecter » des réglages, ou Bluetooth rallumé). */
    fun restart() {
        teardown()
        _status.value = "Reconnexion…"
        start()
        main.postDelayed({ connectBondedIphone() }, 800)
    }

    /**
     * Bluetooth rallumé, iPhone associé ou iPhone qui revient à portée : on se reconnecte tout de suite,
     * sans attendre la vérification toutes les 10 s.
     */
    private val bluetoothReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
            when (intent.action) {
                BluetoothAdapter.ACTION_STATE_CHANGED -> {
                    when (intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, -1)) {
                        BluetoothAdapter.STATE_ON -> main.postDelayed({ restart() }, 1_500)
                        BluetoothAdapter.STATE_TURNING_OFF, BluetoothAdapter.STATE_OFF -> {
                            teardown()
                            _status.value = "Bluetooth de la tablette éteint"
                        }
                    }
                }
                BluetoothDevice.ACTION_BOND_STATE_CHANGED, BluetoothDevice.ACTION_ACL_CONNECTED -> {
                    val device = deviceFrom(intent) ?: return
                    if (!_connected.value && isIphone(device)) {
                        main.postDelayed({ connectTo(device, direct = true, force = false) }, 1_000)
                    }
                }
            }
        }
    }

    private fun registerReceiver() {
        if (receiverRegistered) return
        val filter = IntentFilter().apply {
            addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
            addAction(BluetoothDevice.ACTION_BOND_STATE_CHANGED)
            addAction(BluetoothDevice.ACTION_ACL_CONNECTED)
        }
        runCatching {
            ContextCompat.registerReceiver(context, bluetoothReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
            receiverRegistered = true
        }
    }

    @Suppress("DEPRECATION")
    private fun deviceFrom(intent: Intent): BluetoothDevice? =
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
        else intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)

    private fun isIphone(d: BluetoothDevice): Boolean = try {
        d.address == prefs.getString(KEY_PHONE, null) ||
            d.name?.lowercase().orEmpty().contains("iphone") ||
            (d.bondState == BluetoothDevice.BOND_BONDED &&
                d.bluetoothClass?.majorDeviceClass == android.bluetooth.BluetoothClass.Device.Major.PHONE)
    } catch (_: SecurityException) {
        false
    }

    private val advertiseCallback = object : AdvertiseCallback() {
        override fun onStartSuccess(settingsInEffect: AdvertiseSettings?) {
            if (!_connected.value && gatt == null) _status.value = "En attente de l’iPhone"
        }

        override fun onStartFailure(errorCode: Int) {
            // 3 = annonce déjà en cours : pas une erreur.
            if (errorCode != AdvertiseCallback.ADVERTISE_FAILED_ALREADY_STARTED) _status.value = "Annonce Bluetooth refusée par la tablette (code $errorCode)"
        }
    }

    /**
     * Si l'iPhone est déjà associé à la tablette (Réglages Bluetooth), la tablette se connecte
     * elle-même à lui en Bluetooth basse consommation pour lire ses notifications.
     */
    fun connectBondedIphone() {
        if (_connected.value || linkUp) return
        // Une tentative bloquée depuis plus de 40 s est abandonnée et relancée.
        if (gatt != null && System.currentTimeMillis() - connectStartedAt < 40_000) return
        try {
            if (manager?.adapter?.isEnabled != true) return
            val bonded = manager?.adapter?.bondedDevices.orEmpty()
            val saved = prefs.getString(KEY_PHONE, null)
            val phone = bonded.firstOrNull { it.address == saved } ?: bonded.firstOrNull { isIphone(it) } ?: return
            // On alterne connexion directe (rapide) et connexion automatique (attend que l'iPhone soit à portée).
            directAttempt = !directAttempt
            connectTo(phone, direct = directAttempt, force = true)
        } catch (_: SecurityException) {
        }
    }

    /**
     * Ouvre le lien avec l'iPhone. Sans [force], ne touche pas à un lien déjà établi ou en cours :
     * quand notre propre connexion aboutit, Android annonce aussi « iPhone connecté », ce qui ne doit
     * surtout pas relancer une connexion (sinon elle se coupe elle-même en boucle).
     */
    private fun connectTo(device: BluetoothDevice, direct: Boolean, force: Boolean) {
        if (_connected.value || linkUp) return
        if (!force && gatt != null && System.currentTimeMillis() - connectStartedAt < 40_000) return
        try {
            gatt?.let {
                it.disconnect()
                it.close()
            }
            connectStartedAt = System.currentTimeMillis()
            _status.value = "Connexion à ${device.name ?: "l’iPhone"}…"
            gatt = device.connectGatt(context, !direct, clientCallback, BluetoothDevice.TRANSPORT_LE)
        } catch (_: SecurityException) {
        }
    }

    private val serverCallback = object : BluetoothGattServerCallback() {
        override fun onConnectionStateChange(device: BluetoothDevice, status: Int, newState: Int) {
            if (newState == BluetoothProfile.STATE_CONNECTED && !_connected.value) {
                // L'iPhone s'est connecté : on ouvre un client GATT sur le même lien pour lire ANCS.
                main.post { connectTo(device, direct = true, force = false) }
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                main.post { advertise() }
            }
        }
    }

    private val clientCallback = object : BluetoothGattCallback() {

        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            if (g != gatt) {
                // Ancienne tentative : on la ferme.
                if (newState == BluetoothProfile.STATE_DISCONNECTED) runCatching { g.close() }
                return
            }
            when (newState) {
                BluetoothProfile.STATE_CONNECTED -> {
                    linkUp = true
                    _status.value = "iPhone connecté, ouverture des notifications…"
                    prefs.edit().putString(KEY_PHONE, g.device.address).apply()
                    runCatching { g.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH) }
                    main.postDelayed({ runCatching { g.discoverServices() } }, 600)
                }
                BluetoothProfile.STATE_DISCONNECTED -> {
                    runCatching { g.close() }
                    gatt = null
                    linkUp = false
                    ops.clear()
                    busy = false
                    dataBuffer.reset()
                    _connected.value = false
                    _call.value = null
                    _status.value = if (status == BluetoothGatt.GATT_SUCCESS) "iPhone déconnecté" else "iPhone déconnecté, nouvelle tentative…"
                    main.postDelayed({ advertise() }, 1_000)
                    // Reconnexion rapide (erreur 133, iPhone verrouillé, coupure)
                    main.postDelayed({ connectBondedIphone() }, 2_500)
                }
            }
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            val service = g.getService(ANCS_SERVICE)
            if (service == null) {
                // ANCS n'apparaît qu'une fois le lien chiffré : on demande l'association puis on réessaie.
                _status.value = "Association… accepte la demande sur l’iPhone"
                if (g.device.bondState == BluetoothDevice.BOND_NONE) g.device.createBond()
                main.postDelayed({ g.discoverServices() }, 3_000)
                return
            }
            val dataSource = service.getCharacteristic(DATA_SOURCE) ?: return
            val notifSource = service.getCharacteristic(NOTIFICATION_SOURCE) ?: return
            enqueue { subscribe(g, dataSource) }
            enqueue { subscribe(g, notifSource) }
        }

        override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) {
            if (status != BluetoothGatt.GATT_SUCCESS) {
                // Souvent : association en cours. On recommence un peu plus tard.
                _status.value = "Autorise les notifications sur l’iPhone (code $status)"
                ops.clear()
                busy = false
                main.postDelayed({ g.discoverServices() }, 3_000)
                return
            }
            if (d.characteristic.uuid == NOTIFICATION_SOURCE) {
                _connected.value = true
                _status.value = "Notifications actives"
            }
            next()
        }

        override fun onCharacteristicWrite(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) {
            next()
        }

        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) {
            handle(g, c.uuid, value)
        }

        @Deprecated("Android 12 et moins")
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
            if (Build.VERSION.SDK_INT < 33) {
                @Suppress("DEPRECATION")
                handle(g, c.uuid, c.value ?: return)
            }
        }
    }

    private fun handle(g: BluetoothGatt, uuid: UUID, value: ByteArray) {
        when (uuid) {
            NOTIFICATION_SOURCE -> onNotificationSource(g, value)
            DATA_SOURCE -> onDataSource(value)
        }
    }

    /** 8 octets : EventID, EventFlags, CategoryID, CategoryCount, NotificationUID (4 octets). */
    private fun onNotificationSource(g: BluetoothGatt, v: ByteArray) {
        if (v.size < 8) return
        val eventId = v[0].toInt()
        val flags = v[1].toInt() and 0xFF
        val category = v[2].toInt() and 0xFF
        val uid = v.readIntLe(4)
        // Appel décroché, refusé ou raccroché : la sonnerie disparaît de l'iPhone.
        if (eventId == EVENT_REMOVED) {
            if (_call.value?.uid == uid) _call.value = null
            return
        }
        val preExisting = (flags and 0x04) != 0
        if (eventId != EVENT_ADDED) return
        // Un appel qui sonne déjà quand la tablette se connecte est quand même affiché.
        if (preExisting && category != CATEGORY_INCOMING_CALL) return
        pending[uid] = category to flags
        val cp = g.getService(ANCS_SERVICE)?.getCharacteristic(CONTROL_POINT) ?: return
        val request = byteArrayOf(
            0x00, // GetNotificationAttributes
            *uid.toBytesLe(),
            ATTR_APP_ID,
            ATTR_TITLE, 64, 0,
            ATTR_MESSAGE, 160.toByte(), 0,
        )
        enqueue { write(g, cp, request) }
    }

    /** Réponse : CommandID, UID (4), puis pour chaque attribut : ID, longueur (2), valeur. Peut arriver en plusieurs paquets. */
    private fun onDataSource(v: ByteArray) {
        dataBuffer.write(v)
        val buf = dataBuffer.toByteArray()
        if (buf.size < 5) return
        val uid = buf.readIntLe(1)
        val attrs = mutableMapOf<Int, String>()
        var i = 5
        while (attrs.size < 3) {
            if (i + 3 > buf.size) return // attend la suite
            val id = buf[i].toInt()
            val len = (buf[i + 1].toInt() and 0xFF) or ((buf[i + 2].toInt() and 0xFF) shl 8)
            if (i + 3 + len > buf.size) return
            attrs[id] = String(buf, i + 3, len, Charsets.UTF_8)
            i += 3 + len
        }
        dataBuffer.reset()
        val appId = attrs[ATTR_APP_ID.toInt()].orEmpty()
        val (category, flags) = pending.remove(uid) ?: (0 to 0)
        val isCall = category == CATEGORY_INCOMING_CALL
        val notification = IosNotification(
            uid = uid,
            app = APP_NAMES[appId] ?: appId.substringAfterLast('.').replaceFirstChar { it.uppercase() },
            appId = appId,
            title = attrs[ATTR_TITLE.toInt()].orEmpty(),
            message = attrs[ATTR_MESSAGE.toInt()].orEmpty(),
            receivedAt = System.currentTimeMillis(),
            isCall = isCall,
            canAnswer = (flags and FLAG_POSITIVE_ACTION) != 0,
            canDecline = (flags and FLAG_NEGATIVE_ACTION) != 0,
        )
        if (isCall) _call.value = notification else _latest.value = notification
        if (pending.size > 64) pending.clear()
        if (dataBuffer.size() > 4_096) dataBuffer.reset()
    }

    /** Décroche l'appel entrant (le son reste sur l'iPhone ou sur le Bluetooth de la voiture). */
    fun answerCall() = callAction(ACTION_POSITIVE)

    /** Refuse l'appel entrant. */
    fun declineCall() = callAction(ACTION_NEGATIVE)

    private fun callAction(action: Byte) {
        val call = _call.value ?: return
        val g = gatt ?: return
        val cp = g.getService(ANCS_SERVICE)?.getCharacteristic(CONTROL_POINT) ?: return
        // PerformNotificationAction : CommandID 2, UID (4 octets), ActionID (0 = accepter, 1 = refuser)
        enqueue { write(g, cp, byteArrayOf(0x02, *call.uid.toBytesLe(), action)) }
        _call.value = null
    }

    private fun subscribe(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
        g.setCharacteristicNotification(c, true)
        val cccd = c.getDescriptor(CCCD) ?: return next()
        val enable = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        if (Build.VERSION.SDK_INT >= 33) {
            g.writeDescriptor(cccd, enable)
        } else {
            @Suppress("DEPRECATION")
            cccd.value = enable
            @Suppress("DEPRECATION")
            g.writeDescriptor(cccd)
        }
    }

    private fun write(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) {
        if (Build.VERSION.SDK_INT >= 33) {
            g.writeCharacteristic(c, value, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT)
        } else {
            @Suppress("DEPRECATION")
            c.value = value
            @Suppress("DEPRECATION")
            c.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
            @Suppress("DEPRECATION")
            g.writeCharacteristic(c)
        }
    }

    // Une seule opération GATT à la fois : Android ignore les écritures simultanées.
    private fun enqueue(op: () -> Unit) {
        main.post {
            ops.addLast(op)
            if (!busy) next()
        }
    }

    private fun next() {
        main.post {
            val op = ops.removeFirstOrNull()
            busy = op != null
            op?.invoke()
        }
    }

    private fun ByteArray.readIntLe(at: Int): Int =
        (this[at].toInt() and 0xFF) or
            ((this[at + 1].toInt() and 0xFF) shl 8) or
            ((this[at + 2].toInt() and 0xFF) shl 16) or
            ((this[at + 3].toInt() and 0xFF) shl 24)

    private fun Int.toBytesLe(): ByteArray =
        byteArrayOf(toByte(), (this shr 8).toByte(), (this shr 16).toByte(), (this shr 24).toByte())

    companion object {
        val ANCS_SERVICE: UUID = UUID.fromString("7905F431-B5CE-4E99-A40F-4B1E122D00D0")
        val NOTIFICATION_SOURCE: UUID = UUID.fromString("9FBF120D-6301-42D9-8C58-25E699A21DBD")
        val CONTROL_POINT: UUID = UUID.fromString("69D1D8F3-45E1-49A8-9821-9BBDFDAAD9D9")
        val DATA_SOURCE: UUID = UUID.fromString("22EAC6E9-24D6-4BB5-BE44-B36ACE7C7BFB")
        val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

        private const val KEY_PHONE = "iphone_address"
        private const val EVENT_ADDED = 0
        private const val EVENT_REMOVED = 2
        private const val CATEGORY_INCOMING_CALL = 1
        private const val FLAG_POSITIVE_ACTION = 0x08
        private const val FLAG_NEGATIVE_ACTION = 0x10
        private const val ACTION_POSITIVE: Byte = 0
        private const val ACTION_NEGATIVE: Byte = 1
        private const val ATTR_APP_ID: Byte = 0
        private const val ATTR_TITLE: Byte = 1
        private const val ATTR_MESSAGE: Byte = 3

        private val APP_NAMES = mapOf(
            "com.apple.MobileSMS" to "Messages",
            "com.apple.mobilephone" to "Téléphone",
            "com.apple.facetime" to "FaceTime",
            "com.apple.mobilemail" to "Mail",
            "com.apple.mobilecal" to "Calendrier",
            "net.whatsapp.WhatsApp" to "WhatsApp",
            "com.burbn.instagram" to "Instagram",
            "ph.telegra.Telegraph" to "Telegram",
            "com.toyopagroup.picaboo" to "Snapchat",
            "com.waze.iphone" to "Waze",
        )
    }
}
