package ai.nodemode.formbench

import android.app.Application

class FormbenchApp : Application() {
    val engine: Engine by lazy { Engine(this) }
}
