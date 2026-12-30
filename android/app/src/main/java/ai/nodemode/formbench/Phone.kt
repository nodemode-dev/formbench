package ai.nodemode.formbench

import android.content.Context
import android.content.Intent
import android.net.Uri

class Phone(private val context: Context) {
    fun version(name: String): String = runCatching {
        context.packageManager.getPackageInfo(name, 0).versionName.orEmpty().ifEmpty { "0" }
    }.getOrDefault("")

    fun open(name: String): Boolean {
        val launch = context.packageManager.getLaunchIntentForPackage(name) ?: return false
        return started(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT))
    }

    fun link(address: String): Boolean {
        val uri = Uri.parse(address)
        if (uri.scheme != "formai") return false
        return started(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun started(intent: Intent): Boolean = runCatching { context.startActivity(intent) }.isSuccess
}
