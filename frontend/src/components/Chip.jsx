import React from 'react'

export function Chip ({ pressed = false, ...props }) {
  return <button type="button" className="chip" aria-pressed={pressed} {...props} />
}
