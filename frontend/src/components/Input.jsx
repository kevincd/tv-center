import React, { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export function Input ({ readOnly, onKeyDown, ...props }) {
  var tv = document.documentElement.classList.contains('tv')
  var [editing, setEditing] = useState(false), input = useRef(null)
  useLayoutEffect(function () {
    if (editing) input.current.focus()
  }, [editing])
  function edit () {
    if (!tv || readOnly || editing) return
    input.current.blur() // Tizen opens its keyboard on a new editable focus.
    flushSync(function () { setEditing(true) })
  }
  return <input {...props} data-tv-input={tv && !readOnly ? '' : undefined} ref={input} readOnly={readOnly || (tv && !editing)}
    title={tv && !readOnly ? 'Pulsa OK para escribir' : props.title}
    onClick={edit} onBlur={function () { setEditing(false) }} onKeyDown={function (e) {
      var key = e.keyCode === 10009 || e.keyCode === 27 ? 'Escape' : e.keyCode === 13 ? 'Enter' : e.key
      if (tv && !readOnly) {
        if (!editing && key === 'Enter') { e.preventDefault(); e.stopPropagation(); edit(); return }
        if (editing && key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          input.current.blur()
          flushSync(function () { setEditing(false) })
          input.current.focus()
          return
        }
        if (!editing && key && key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) edit()
      }
      if (onKeyDown) onKeyDown(e)
    }} />
}

