import React, { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDialogFocus } from '../dialog.js'
import { Button } from './Button.jsx'

function SelectOptions ({ options, value, label, onChange, onClose }) {
  var enabled = options.filter(function (option) { return !option.props.disabled })
  var current = enabled.findIndex(function (option) { return String(option.props.value === undefined ? option.props.children : option.props.value) === String(value) })
  var [index, setIndex] = useState(Math.max(0, current)), list = useRef(null)
  useDialogFocus('#selectdlg [tabindex="0"], #selectcancel', '#q')
  useLayoutEffect(function () {
    var active = list.current.querySelector('[tabindex="0"]')
    if (active) { active.focus(); active.scrollIntoView({ block: 'nearest' }) }
  }, [index])
  return createPortal(<section id="selectdlg" className="open" role="dialog" aria-modal="true" aria-labelledby="selectheading"
    onClick={function (e) { if (e.target === e.currentTarget) onClose() }} onKeyDown={function (e) {
      var key = { 13: 'Enter', 27: 'Escape', 38: 'ArrowUp', 40: 'ArrowDown', 10009: 'Escape' }[e.keyCode] || e.key
      if (key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return }
      if ((key === 'ArrowUp' || key === 'ArrowDown') && enabled.length) {
        e.preventDefault()
        e.stopPropagation()
        setIndex((index + (key === 'ArrowUp' ? -1 : 1) + enabled.length) % enabled.length)
      }
    }}>
    <div className="select-box">
      <h2 id="selectheading">{label}</h2>
      <div ref={list} role="listbox" aria-label={label}>
        {enabled.map(function (option, i) {
          var next = String(option.props.value === undefined ? option.props.children : option.props.value)
          return <button type="button" role="option" key={next} aria-selected={String(value) === next} tabIndex={i === index ? 0 : -1}
            onFocus={function () { if (i !== index) setIndex(i) }} onClick={function () { onChange({ target: { value: next } }); onClose() }}>{option.props.children}</button>
        })}
      </div>
      <Button id="selectcancel" onClick={onClose}>Cancelar</Button>
    </div>
  </section>, document.body)
}

export function Select ({ children, value, onChange, className = 'select', ...props }) {
  var [open, setOpen] = useState(false)
  if (!document.documentElement.classList.contains('tv')) return <select {...props} className={className} value={value} onChange={onChange}>{children}</select>
  var options = React.Children.toArray(children)
  var selected = options.find(function (option) { return String(option.props.value === undefined ? option.props.children : option.props.value) === String(value) })
  return <>
    <Button {...props} className={className + ' tv-select'} aria-haspopup="dialog" aria-expanded={open}
      onClick={function () { setOpen(true) }}>{selected ? selected.props.children : 'Elegir'} <span aria-hidden="true">▾</span></Button>
    {open && !props.disabled && <SelectOptions options={options} value={value}
      label={props['aria-label'] || 'Elegir opción'}
      onChange={onChange} onClose={function () { setOpen(false) }} />}
  </>
}
