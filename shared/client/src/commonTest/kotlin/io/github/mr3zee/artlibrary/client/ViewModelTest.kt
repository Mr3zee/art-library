package io.github.mr3zee.artlibrary.client

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals

@OptIn(ExperimentalCoroutinesApi::class)
class ViewModelTest {
    private class Counter : ViewModel<Int>(0, UnconfinedTestDispatcher()) {
        var starts = 0

        override fun onFirstSubscribe() {
            starts++
        }

        fun increment() {
            mutableState.value++
        }
    }

    @Test
    fun startsOnFirstSubscribeOnly() {
        Counter().use { model ->
            assertEquals(0, model.starts)
            model.subscribe {}.cancel()
            model.subscribe {}
            assertEquals(1, model.starts)
        }
    }

    @Test
    fun notifiesUntilTheEndOfTheSubscription() = runTest {
        Counter().use { model ->
            val seen = mutableListOf<Int>()
            val subscription = model.subscribe { seen += model.state.value }
            model.increment()
            subscription.cancel()
            model.increment()
            assertEquals(listOf(0, 1), seen)
        }
    }
}
