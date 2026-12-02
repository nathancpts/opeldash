package fr.kuuro.opeldash

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** Petit client HTTP sans dépendance. À appeler hors du fil principal (Dispatchers.IO). */
object Http {
    private const val USER_AGENT = "OpelDash/0.5 (application personnelle de tableau de bord)"

    fun get(url: String, timeoutMs: Int = 10_000): Pair<Int, String> = request(url, null, timeoutMs)

    fun postJson(url: String, body: JSONObject, timeoutMs: Int = 15_000): Pair<Int, String> =
        request(url, body.toString(), timeoutMs)

    fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    private fun request(url: String, body: String?, timeoutMs: Int): Pair<Int, String> {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = timeoutMs
            c.readTimeout = timeoutMs
            c.setRequestProperty("User-Agent", USER_AGENT)
            c.setRequestProperty("Accept", "application/json")
            if (body != null) {
                c.requestMethod = "POST"
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val code = c.responseCode
            val stream = if (code in 200..299) c.inputStream else c.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            return code to text
        } finally {
            c.disconnect()
        }
    }
}
