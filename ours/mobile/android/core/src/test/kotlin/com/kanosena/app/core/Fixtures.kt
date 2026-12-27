package com.kanosena.app.core

import java.io.File
import kotlinx.serialization.DeserializationStrategy

fun <T> fixture(name: String, type: DeserializationStrategy<T>): T =
    json.decodeFromString(type, File(System.getProperty("fixtures"), "$name.json").readText())
