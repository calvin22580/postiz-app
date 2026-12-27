package com.kanosena.app.core

import java.io.File
import kotlinx.serialization.DeserializationStrategy

fun <T> fixture(name: String, type: DeserializationStrategy<T>): T =
    json.decodeFromString(type, fixtureText(name))

fun fixtureText(name: String): String = File(System.getProperty("fixtures"), "$name.json").readText()
