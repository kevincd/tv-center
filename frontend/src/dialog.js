import { useLayoutEffect } from 'react'

export function useDialogFocus (selector, fallback) {
  useLayoutEffect(function () {
    var previous = document.activeElement
    document.querySelector(selector).focus()
    return function () {
      var target = previous && document.documentElement.contains(previous) ? previous : document.querySelector(fallback)
      if (target) target.focus()
    }
  }, [])
}
