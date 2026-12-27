package com.kanosena.app

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/**
 * Goes on with photos the owner has said yes to: when the app is closed, and
 * as soon as there is a connection again. It never says yes itself.
 */
class PhotoJob : JobService() {
    private var work: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        val app = application as KanosenaApp
        if (app.vault.token == null) return false
        isRunning = true
        work = app.scope.launch {
            app.photos.reopen(app.api)
            app.photos.carryOn()
            app.photos.hurry()
            app.photos.finishWork()
            isRunning = false
            // a full phone, say: once more later, and later still after that
            jobFinished(params, app.photos.state.value.isUnfinished)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        work?.cancel()
        isRunning = false
        return (application as KanosenaApp).photos.state.value.isUnfinished
    }

    companion object {
        private var isRunning = false

        /** Also for after the phone was turned off and on. */
        fun plan(context: Context) {
            // planning it again would stop the one that is at it
            if (isRunning) return
            val scheduler = context.getSystemService(JobScheduler::class.java)
            fun job(soon: Boolean) = JobInfo.Builder(1, ComponentName(context, PhotoJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .apply { if (soon && Build.VERSION.SDK_INT >= 31) setExpedited(true) }
                .build()
            // a phone gives each app only so many that start at once
            if (scheduler.schedule(job(true)) != JobScheduler.RESULT_SUCCESS) scheduler.schedule(job(false))
        }
    }
}
