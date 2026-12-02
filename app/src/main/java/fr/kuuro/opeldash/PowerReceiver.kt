package fr.kuuro.opeldash

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Contact mis = tablette alimentée par le 12 V après contact.
 * Enregistré dynamiquement : Android n'envoie plus ces événements aux récepteurs du manifeste.
 */
class PowerReceiver(private val context: Context) : BroadcastReceiver() {

    private val _isPowered = MutableStateFlow(currentlyPowered())
    val isPowered: StateFlow<Boolean> = _isPowered

    init {
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_POWER_CONNECTED)
            addAction(Intent.ACTION_POWER_DISCONNECTED)
        }
        ContextCompat.registerReceiver(context, this, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onReceive(ctx: Context, intent: Intent) {
        _isPowered.value = intent.action == Intent.ACTION_POWER_CONNECTED
    }

    private fun currentlyPowered(): Boolean {
        val battery = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val plugged = battery?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
        return plugged != 0
    }

    fun unregister() {
        try { context.unregisterReceiver(this) } catch (_: Exception) {}
    }
}
