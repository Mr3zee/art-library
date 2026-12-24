package io.github.mr3zee.artlibrary.domain

import java.text.Normalizer

internal actual fun decomposed(text: String): String = Normalizer.normalize(text, Normalizer.Form.NFKD)
