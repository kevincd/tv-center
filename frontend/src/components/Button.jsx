import React from 'react'

export function Button ({ variant = 'secondary', className = '', ...props }) {
  return <button type="button" className={'button-' + variant + ' ' + className} {...props} />
}
