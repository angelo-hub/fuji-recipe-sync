import React, { forwardRef } from 'react'

import { colors } from '@/lib/theme'
import { ActivityIndicator, Pressable, Text, type PressableProps } from 'react-native'

import { haptic } from '@/lib/haptics'

type Variant = 'primary' | 'secondary' | 'ghost' | 'destructive' | 'ghostDestructive'
type Size = 'md' | 'lg'

type Props = Omit<PressableProps, 'style' | 'className'> & {
  title: string
  variant?: Variant
  size?: Size
  loading?: boolean
  fullWidth?: boolean
  className?: string
}

// iOS button styles in the app's amber tint: filled (primary), tinted gray
// (secondary), plain (ghost) and destructive. Active states shift a shade so a
// press feels tactile without bespoke animation.
const sizeContainer: Record<Size, string> = {
  md: 'min-h-[42px] px-4 py-2.5',
  lg: 'min-h-[52px] px-5 py-3.5',
}
const variantContainer: Record<Variant, string> = {
  primary: 'bg-accent-600 active:bg-accent-700 dark:bg-accent-500 dark:active:bg-accent-600',
  secondary: 'bg-fill active:opacity-70 dark:bg-fill-dark',
  ghost: 'bg-transparent active:bg-fill dark:active:bg-fill-dark',
  destructive: 'bg-red-600 active:bg-red-700',
  ghostDestructive: 'bg-transparent active:bg-fill dark:active:bg-fill-dark',
}
const variantText: Record<Variant, string> = {
  primary: 'text-white',
  secondary: 'text-accent-700 dark:text-accent-300',
  ghost: 'text-accent-600 dark:text-accent-400',
  destructive: 'text-white',
  ghostDestructive: 'text-red-600 dark:text-red-400',
}
const sizeText: Record<Size, string> = {
  md: 'text-subhead font-semibold tracking-tight',
  lg: 'text-body font-semibold tracking-tight',
}

export const Button = forwardRef<React.ComponentRef<typeof Pressable>, Props>(function Button(
  {
    title,
    onPress,
    variant = 'primary',
    size = 'md',
    disabled = false,
    loading = false,
    fullWidth = false,
    className,
    ...rest
  },
  ref,
) {
  const isDisabled = disabled || loading
  const classes = [
    'items-center justify-center rounded-2xl',
    sizeContainer[size],
    variantContainer[variant],
    fullWidth ? 'self-stretch' : 'self-start',
    isDisabled ? 'opacity-40' : '',
    className ?? '',
  ]
    .join(' ')
    .trim()
  const handlePress = isDisabled
    ? undefined
    : (event: Parameters<NonNullable<PressableProps['onPress']>>[0]) => {
        haptic(variant === 'destructive' || variant === 'ghostDestructive' ? 'warn' : 'tap')
        onPress?.(event)
      }
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled }}
      onPress={handlePress}
      {...rest}
      className={classes}
    >
      {loading ? (
        <ActivityIndicator
          color={
            variant === 'primary' || variant === 'destructive' ? colors.onFill : colors.accent[600]
          }
        />
      ) : (
        <Text className={`${sizeText[size]} ${variantText[variant]}`}>{title}</Text>
      )}
    </Pressable>
  )
})
