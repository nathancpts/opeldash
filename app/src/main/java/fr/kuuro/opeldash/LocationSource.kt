package fr.kuuro.opeldash

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.os.Looper
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow

/** Une position GPS brute. Le lissage et le choix de la source de vitesse se font dans le ViewModel. */
data class GpsFix(
    val speedKmh: Float,
    val speedAccuracyKmh: Float?,
    val bearing: Float,
    val lat: Double,
    val lon: Double,
    val accuracyM: Float,
    val timeMs: Long,
)

class LocationSource(context: Context) {

    private val client = LocationServices.getFusedLocationProviderClient(context)

    @SuppressLint("MissingPermission")
    fun updates(): Flow<GpsFix> = callbackFlow {
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 500L)
            .setMinUpdateIntervalMillis(200L)
            .setWaitForAccurateLocation(false)
            .build()

        val callback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                val loc = result.lastLocation ?: return
                val speedAcc = if (Build.VERSION.SDK_INT >= 26 && loc.hasSpeedAccuracy()) {
                    loc.speedAccuracyMetersPerSecond * 3.6f
                } else null
                trySend(
                    GpsFix(
                        speedKmh = if (loc.hasSpeed()) loc.speed * 3.6f else 0f,
                        speedAccuracyKmh = speedAcc,
                        bearing = loc.bearing,
                        lat = loc.latitude,
                        lon = loc.longitude,
                        accuracyM = loc.accuracy,
                        timeMs = System.currentTimeMillis(),
                    )
                )
            }
        }

        client.requestLocationUpdates(request, callback, Looper.getMainLooper())
        awaitClose { client.removeLocationUpdates(callback) }
    }
}
