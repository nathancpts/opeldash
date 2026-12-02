package fr.kuuro.opeldash

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.UUID

data class ObdData(
    val speedKmh: Int? = null,
    val rpm: Int? = null,
    val coolantC: Int? = null,
    val batteryV: Float? = null,
    val speedTimeMs: Long = 0L,
)

/**
 * Boîtier ELM327 en Bluetooth classique (Vgate iCar Pro 2S, OBDLink MX+, vLinker…).
 * Le boîtier doit d'abord être associé dans les réglages Bluetooth de la tablette.
 * La vitesse (PID 0D) est lue en boucle, le régime (0C) aussi ; température (05) et tension (ATRV) plus rarement.
 */
class ObdSource(context: Context) {

    private val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter

    private val _data = MutableStateFlow(ObdData())
    val data: StateFlow<ObdData> = _data

    private val _connected = MutableStateFlow(false)
    val connected: StateFlow<Boolean> = _connected

    private var job: Job? = null

    fun start(scope: CoroutineScope) {
        if (job != null) return
        job = scope.launch(Dispatchers.IO) {
            while (isActive) {
                val device = findAdapter()
                if (device == null) {
                    delay(10_000)
                    continue
                }
                try {
                    runSession(device)
                } catch (_: IOException) {
                } catch (_: SecurityException) {
                }
                _connected.value = false
                delay(5_000)
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun findAdapter(): BluetoothDevice? {
        val names = listOf("obd", "vgate", "icar", "vlinker", "obdlink", "elm", "v-link")
        return try {
            adapter?.bondedDevices?.firstOrNull { d ->
                val n = d.name?.lowercase() ?: return@firstOrNull false
                names.any { n.contains(it) }
            }
        } catch (_: SecurityException) {
            null
        }
    }

    @SuppressLint("MissingPermission")
    private suspend fun runSession(device: BluetoothDevice) {
        device.createRfcommSocketToServiceRecord(SPP).use { socket ->
            adapter?.cancelDiscovery()
            socket.connect()
            val elm = Elm(socket.inputStream, socket.outputStream)
            elm.send("ATZ", timeoutMs = 4_000)
            listOf("ATE0", "ATL0", "ATS0", "ATH0", "ATSP0").forEach { elm.send(it) }
            elm.pid("0100", timeoutMs = 8_000) // laisse le boîtier trouver le protocole du véhicule
            _connected.value = true

            var tick = 0
            while (currentCoroutineContextActive()) {
                elm.pid("010D")?.firstOrNull()?.let { kmh ->
                    _data.update { it.copy(speedKmh = kmh, speedTimeMs = System.currentTimeMillis()) }
                }
                elm.pid("010C")?.let { b ->
                    if (b.size >= 2) _data.update { it.copy(rpm = (b[0] * 256 + b[1]) / 4) }
                }
                if (tick % 10 == 0) {
                    elm.pid("0105")?.firstOrNull()?.let { a -> _data.update { it.copy(coolantC = a - 40) } }
                    val volts = elm.send("ATRV").filter { it.isDigit() || it == '.' }.toFloatOrNull()
                    if (volts != null) _data.update { it.copy(batteryV = volts) }
                }
                tick++
                delay(50)
            }
        }
    }

    private suspend fun currentCoroutineContextActive(): Boolean =
        kotlin.coroutines.coroutineContext.isActive

    private class Elm(private val input: InputStream, private val output: OutputStream) {

        fun send(cmd: String, timeoutMs: Long = 2_000): String {
            output.write("$cmd\r".toByteArray())
            output.flush()
            val sb = StringBuilder()
            val deadline = System.currentTimeMillis() + timeoutMs
            while (System.currentTimeMillis() < deadline) {
                if (input.available() > 0) {
                    val c = input.read()
                    if (c == -1) throw IOException("Connexion OBD fermée")
                    if (c.toChar() == '>') return sb.toString().trim()
                    sb.append(c.toChar())
                } else {
                    Thread.sleep(5)
                }
            }
            throw IOException("Pas de réponse du boîtier à $cmd")
        }

        /** Envoie une requête mode 01 et renvoie les octets de données, ou null si le véhicule ne répond pas. */
        fun pid(cmd: String, timeoutMs: Long = 2_000): IntArray? {
            val raw = send(cmd, timeoutMs).uppercase().filter { it.isLetterOrDigit() }
            val header = "4" + cmd.substring(1, 2) + cmd.substring(2, 4)
            val idx = raw.indexOf(header)
            if (idx < 0) return null
            return raw.substring(idx + header.length)
                .chunked(2)
                .takeWhile { it.length == 2 }
                .mapNotNull { it.toIntOrNull(16) }
                .toIntArray()
        }
    }

    companion object {
        private val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    }
}
