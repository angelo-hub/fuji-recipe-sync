import {
  FILMS,
  describe,
  describeShooting,
  type AgentProposal,
  type Film,
  type Source,
  type StudioProposal,
} from '@fuji-sync/recipes'
import React, { useEffect } from 'react'
import { Linking, Pressable, Text, TextInput, View } from 'react-native'
import Animated, {
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'

import { statusNote, useAssistant, type ChatMessage } from '@/lib/assistant'
import { isWikipediaUrl } from '@/lib/lookup'
import { haptic } from '@/lib/haptics'
import { showToast } from '@/lib/toast'
import { useThemeColors } from '@/lib/theme'
import { Button } from '@/ui/Button'
import { useReduceMotion } from '@/ui/Card'
import { FilmSwatch } from '@/ui/FilmSwatch'
import { Icon } from '@/ui/Icon'

// The pieces of the assistant's chat: its avatar, message bubbles, the card
// that shows a proposed change, the typing indicator and the message box.
// User messages sit on the right in the amber tint; the assistant's sit on the
// left on a card surface, with its avatar on the first of a run.

/** The assistant's mark: sparkles on a soft amber disc. */
export function AssistantAvatar({ size = 28 }: { size?: number }): React.JSX.Element {
  const { tint } = useThemeColors()
  return (
    <View
      className="items-center justify-center rounded-full bg-accent-100 dark:bg-accent-900"
      style={{ width: size, height: size }}
    >
      <Icon name="sparkles" size={size * 0.55} color={tint} />
    </View>
  )
}

/** Fades a new message in from slightly below, unless Reduce Motion is on. */
function Entering({ children, className }: { children: React.ReactNode; className?: string }) {
  const reduce = useReduceMotion()
  return (
    <Animated.View entering={reduce ? undefined : FadeInDown.duration(220)} className={className}>
      {children}
    </Animated.View>
  )
}

export function UserBubble({ text }: { text: string }): React.JSX.Element {
  return (
    <Entering className="max-w-[82%] self-end">
      <View className="rounded-3xl rounded-br-md bg-accent-600 px-4 py-2.5 dark:bg-accent-500">
        <Text className="text-body text-white">{text}</Text>
      </View>
    </Entering>
  )
}

/** An assistant message; `avatar` false continues a run without repeating the mark. */
export function AssistantBubble({
  children,
  avatar = true,
  error = false,
  below,
  sources,
}: {
  children: React.ReactNode
  avatar?: boolean
  error?: boolean
  /** Pages looked up for this answer, linked under the text. */
  sources?: readonly Source[]
  /** Shown under the bubble, aligned with it (a proposal, suggestions). */
  below?: React.ReactNode
}): React.JSX.Element {
  return (
    <Entering className="flex-row items-end gap-2 self-stretch">
      <View style={{ width: 28 }}>{avatar ? <AssistantAvatar /> : null}</View>
      <View className="flex-1 gap-2">
        <View
          className={`max-w-[92%] self-start rounded-3xl rounded-bl-md px-4 py-2.5 ${
            error ? 'bg-red-50 dark:bg-red-950' : 'bg-card shadow-soft dark:bg-card-dark'
          }`}
        >
          {typeof children === 'string' ? (
            <Text
              className={`text-body ${
                error ? 'text-red-700 dark:text-red-300' : 'text-neutral-900 dark:text-neutral-100'
              }`}
            >
              {children}
            </Text>
          ) : (
            children
          )}
          {sources !== undefined && sources.length > 0 ? <Sources sources={sources} /> : null}
        </View>
        {below}
      </View>
    </Entering>
  )
}

/** "Wikipedia: Kodak Aerochrome", each opening the page. */
function Sources({ sources }: { sources: readonly Source[] }): React.JSX.Element {
  const { tint } = useThemeColors()
  return (
    <View className="mt-1.5 gap-1">
      {sources
        .filter((s) => isWikipediaUrl(s.url))
        .map((s) => (
          <Pressable
            key={s.url}
            onPress={() => void Linking.openURL(s.url)}
            hitSlop={6}
            accessibilityRole="link"
            accessibilityLabel={`Open ${s.title} on Wikipedia`}
            className="flex-row items-center gap-1"
          >
            <Icon name="link" size={11} color={tint} />
            <Text className="text-footnote" style={{ color: tint }} numberOfLines={1}>
              Wikipedia: {s.title}
            </Text>
          </Pressable>
        ))}
    </View>
  )
}

/** Three dots that pulse in turn while the model is answering. */
export function TypingBubble({ activity }: { activity?: string }): React.JSX.Element {
  return (
    <AssistantBubble>
      <View className="min-h-[22px] flex-row items-center gap-1.5 px-0.5">
        {activity !== undefined ? (
          <>
            <Icon name="link" size={12} />
            <Text className="mr-1 text-footnote text-neutral-600 dark:text-neutral-300">
              {activity}
            </Text>
          </>
        ) : null}
        {[0, 1, 2].map((i) => (
          <Dot key={i} index={i} />
        ))}
      </View>
    </AssistantBubble>
  )
}

function Dot({ index }: { index: number }): React.JSX.Element {
  const reduce = useReduceMotion()
  const o = useSharedValue(0.3)
  useEffect(() => {
    if (reduce) return
    o.value = withDelay(
      index * 160,
      withRepeat(
        withSequence(withTiming(1, { duration: 360 }), withTiming(0.3, { duration: 360 })),
        -1,
      ),
    )
  }, [index, o, reduce])
  const style = useAnimatedStyle(() => ({ opacity: o.value }))
  return (
    <Animated.View
      style={style}
      className="h-2 w-2 rounded-full bg-neutral-500 dark:bg-neutral-400"
    />
  )
}

const isFilm = (v: string): v is Film => (FILMS as readonly string[]).includes(v)

/** One setting's old and new value: "Auto R+2 B-4 → Auto R+4 B-6". */
function ChangeRow({
  label,
  from,
  to,
  last,
}: {
  label: string
  from: string
  to: string
  last: boolean
}) {
  const { system } = useThemeColors()
  const film = label === 'Film simulation'
  return (
    <View
      className={`flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 ${
        last ? '' : 'border-b border-neutral-200 dark:border-neutral-800'
      }`}
    >
      <Text className="text-subhead text-neutral-700 dark:text-neutral-300">{label}</Text>
      <View className="flex-shrink flex-row flex-wrap items-center justify-end gap-1.5">
        {film && isFilm(from) ? <FilmSwatch film={from} size={16} /> : null}
        <Text className="text-subhead text-neutral-500 dark:text-neutral-400">
          {from || 'Not used'}
        </Text>
        <Icon name="arrowRight" size={12} color={system('gray')} />
        <View className="flex-row items-center gap-1.5 rounded-full bg-accent-50 px-2.5 py-0.5 dark:bg-accent-900">
          {film && isFilm(to) ? <FilmSwatch film={to} size={14} /> : null}
          <Text className="text-subhead font-semibold text-accent-700 dark:text-accent-200">
            {to || 'Not used'}
          </Text>
        </View>
      </View>
    </View>
  )
}

const OUTCOME: Record<NonNullable<ChatMessage['outcome']>, string> = {
  applied: 'Applied · saved as a new version',
  forked: 'Saved as a new recipe',
  added: 'Added to your library',
  dismissed: 'Dismissed',
}

/** The change the assistant proposes, with what to do about it. */
export function ProposalCard({
  proposal,
  outcome,
  stale = false,
  onApply,
  onFork,
  onDismiss,
}: {
  proposal: AgentProposal
  outcome: ChatMessage['outcome']
  /**
   * The recipe changed since this was proposed (another change was applied).
   * Applying it would undo that, so only Save as fork is offered.
   */
  stale?: boolean
  onApply: () => void
  onFork: () => void
  onDismiss: () => void
}): React.JSX.Element {
  const { system } = useThemeColors()
  const settled = outcome !== undefined
  const n = proposal.changes.length
  return (
    <View
      className={`self-stretch overflow-hidden rounded-3xl bg-card shadow-raised dark:bg-card-dark ${
        outcome === 'dismissed' ? 'opacity-50' : ''
      }`}
    >
      <View className="flex-row items-center gap-2 border-b border-neutral-200 px-4 pb-2.5 pt-3 dark:border-neutral-800">
        <Icon name="tone" size={15} color={system('gray')} />
        <Text className="flex-1 text-footnote font-semibold text-neutral-600 dark:text-neutral-300">
          {n === 1 ? '1 change' : `${n} changes`}
        </Text>
      </View>
      <View className="px-4">
        {proposal.changes.map((c, i) => (
          <ChangeRow key={c.label} {...c} last={i === n - 1} />
        ))}
      </View>
      {proposal.notes.length > 0 ? (
        <View className="gap-1 px-4 pb-2">
          {proposal.notes.map((note) => (
            <View key={note} className="flex-row items-start gap-1.5">
              <Icon name="info" size={13} color={system('gray')} />
              <Text className="flex-1 text-footnote text-neutral-500 dark:text-neutral-400">
                {note}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {settled ? (
        <Animated.View
          entering={FadeIn.duration(180)}
          className="flex-row items-center gap-2 bg-fill px-4 py-3 dark:bg-fill-dark"
        >
          {outcome !== 'dismissed' ? <Icon name="check" size={16} color={system('green')} /> : null}
          <Text className="text-footnote font-semibold text-neutral-600 dark:text-neutral-300">
            {OUTCOME[outcome]}
          </Text>
        </Animated.View>
      ) : (
        <View className="gap-2 px-3 pb-3 pt-1">
          {stale ? (
            <View className="flex-row items-start gap-1.5 px-1">
              <Icon name="warning" size={13} color={system('orange')} />
              <Text className="flex-1 text-footnote text-neutral-500 dark:text-neutral-400">
                The recipe changed since this suggestion. Ask again to build on it, or save this as
                a fork.
              </Text>
            </View>
          ) : null}
          <View className="flex-row items-center gap-2">
            {stale ? null : <Button title="Apply" onPress={onApply} className="flex-1" />}
            <Button title="Save as fork" variant="secondary" onPress={onFork} className="flex-1" />
            <Pressable
              onPress={() => {
                haptic('toggle')
                onDismiss()
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              className="h-[42px] w-[42px] items-center justify-center rounded-full active:bg-fill dark:active:bg-fill-dark"
            >
              <Icon name="close" size={16} color={system('gray')} />
            </Pressable>
          </View>
        </View>
      )}
    </View>
  )
}

/**
 * A new recipe the studio wrote: its film look as a banner with the name, every
 * setting (the ones changed from its starting point marked), and Add to library.
 */
export function DraftCard({
  draft,
  outcome,
  onAdd,
  onDismiss,
}: {
  draft: StudioProposal
  outcome: ChatMessage['outcome']
  onAdd: () => void
  onDismiss: () => void
}): React.JSX.Element {
  const { system } = useThemeColors()
  const changed = new Set(draft.changes.map((c) => c.label))
  const lines = [...describe(draft.recipe), ...describeShooting(draft.recipe)]
  return (
    <View
      className={`self-stretch overflow-hidden rounded-3xl bg-card shadow-raised dark:bg-card-dark ${
        outcome === 'dismissed' ? 'opacity-50' : ''
      }`}
    >
      <FilmSwatch film={draft.recipe.film} size={92} radius={0} wide>
        <View className="flex-1 justify-end p-3">
          <View className="self-start rounded-2xl bg-black/35 px-3 py-2">
            <Text className="text-label font-semibold uppercase tracking-caps text-white/80">
              {draft.basedOn !== undefined ? `From ${draft.basedOn}` : draft.recipe.film}
            </Text>
            <Text className="text-title3 font-bold text-white" numberOfLines={1}>
              {draft.recipe.name}
            </Text>
          </View>
        </View>
      </FilmSwatch>
      <View className="px-4 py-1.5">
        {lines.map((l, i) => {
          const hot = changed.has(l.label)
          return (
            <View
              key={l.label}
              className={`flex-row items-center justify-between gap-3 py-1.5 ${
                i < lines.length - 1 ? 'border-b border-neutral-100 dark:border-neutral-800' : ''
              }`}
            >
              <Text className="text-footnote text-neutral-600 dark:text-neutral-400">
                {l.label}
              </Text>
              {hot ? (
                <View className="rounded-full bg-accent-50 px-2 py-0.5 dark:bg-accent-900">
                  <Text className="text-footnote font-semibold text-accent-700 dark:text-accent-200">
                    {l.value}
                  </Text>
                </View>
              ) : (
                <Text className="text-footnote font-medium text-neutral-900 dark:text-neutral-100">
                  {l.value}
                </Text>
              )}
            </View>
          )
        })}
      </View>
      {draft.notes.length > 0 ? (
        <View className="gap-1 px-4 pb-2">
          {draft.notes.map((note) => (
            <View key={note} className="flex-row items-start gap-1.5">
              <Icon name="info" size={13} color={system('gray')} />
              <Text className="flex-1 text-footnote text-neutral-500 dark:text-neutral-400">
                {note}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {outcome !== undefined ? (
        <Animated.View
          entering={FadeIn.duration(180)}
          className="flex-row items-center gap-2 bg-fill px-4 py-3 dark:bg-fill-dark"
        >
          {outcome !== 'dismissed' ? <Icon name="check" size={16} color={system('green')} /> : null}
          <Text className="text-footnote font-semibold text-neutral-600 dark:text-neutral-300">
            {OUTCOME[outcome]}
          </Text>
        </Animated.View>
      ) : (
        <View className="flex-row items-center gap-2 px-3 pb-3 pt-1">
          <Button title="Add to library" onPress={onAdd} className="flex-1" />
          <Pressable
            onPress={() => {
              haptic('toggle')
              onDismiss()
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            className="h-[42px] w-[42px] items-center justify-center rounded-full active:bg-fill dark:active:bg-fill-dark"
          >
            <Icon name="close" size={16} color={system('gray')} />
          </Pressable>
        </View>
      )}
    </View>
  )
}

/**
 * Why the assistant is in basic mode and how to get the model (download it on
 * Android, switch Apple Intelligence on), or nothing when the model is ready.
 */
export function ModelNote(): React.JSX.Element | null {
  const { tint, system } = useThemeColors()
  const status = useAssistant((s) => s.status)
  const backend = useAssistant((s) => s.backend)
  const progress = useAssistant((s) => s.progress)
  const note = statusNote(status, backend)
  if (note === undefined && progress === undefined) return null
  const download = (): void =>
    void useAssistant
      .getState()
      .download()
      .catch((e: unknown) =>
        showToast(`Download failed: ${e instanceof Error ? e.message : String(e)}`, 'error'),
      )
  return (
    <View className="flex-row items-start gap-2 px-2">
      <Icon name="info" size={14} color={system('gray')} />
      <View className="flex-1 gap-1">
        {note !== undefined ? (
          <Text className="text-footnote text-neutral-500 dark:text-neutral-400">{note}</Text>
        ) : null}
        {progress !== undefined ? (
          <Text className="text-footnote font-semibold text-neutral-600 dark:text-neutral-300">
            Downloading {backend}… {Math.round(progress * 100)}%
          </Text>
        ) : status === 'downloadable' ? (
          <Pressable onPress={download} hitSlop={8} accessibilityRole="button">
            <Text className="text-footnote font-semibold" style={{ color: tint }}>
              Download {backend}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

/** Which engine answers, as a small badge: a green dot when it's the phone's model. */
export function EngineBadge(): React.JSX.Element {
  const status = useAssistant((s) => s.status)
  const backend = useAssistant((s) => s.backend)
  const live = status === 'available'
  return (
    <View className="flex-row items-center gap-1.5 rounded-full bg-fill px-2.5 py-1 dark:bg-fill-dark">
      <View className={`h-1.5 w-1.5 rounded-full ${live ? 'bg-green-500' : 'bg-neutral-400'}`} />
      <Text className="text-caption font-semibold text-neutral-600 dark:text-neutral-300">
        {live ? backend : status === 'checking' ? 'Checking…' : 'Basic'}
      </Text>
    </View>
  )
}

/** Suggested requests as tappable pills. */
export function Suggestions({
  items,
  onPick,
}: {
  items: readonly string[]
  onPick: (text: string) => void
}): React.JSX.Element {
  return (
    <View className="flex-row flex-wrap gap-2">
      {items.map((s) => (
        <Pressable
          key={s}
          onPress={() => {
            haptic('toggle')
            onPick(s)
          }}
          accessibilityRole="button"
          className="rounded-full border border-accent-200 bg-card px-3.5 py-2 active:opacity-70 dark:border-accent-800 dark:bg-card-dark"
        >
          <Text className="text-footnote font-medium text-accent-700 dark:text-accent-300">
            {s}
          </Text>
        </Pressable>
      ))}
    </View>
  )
}

/** The message box: a rounded field with the send button inside it. */
export function Composer({
  value,
  onChange,
  onSend,
  busy,
  placeholder = 'Describe a look…',
}: {
  value: string
  onChange: (t: string) => void
  onSend: () => void
  busy: boolean
  placeholder?: string
}): React.JSX.Element {
  const { placeholder: placeholderColor } = useThemeColors()
  const ready = !busy && value.trim() !== ''
  return (
    <View className="flex-row items-end gap-2 rounded-3xl bg-card py-1.5 pl-4 pr-1.5 shadow-raised dark:bg-card-dark">
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={placeholderColor}
        multiline
        onSubmitEditing={onSend}
        submitBehavior="submit"
        returnKeyType="send"
        className="max-h-[120px] flex-1 py-1.5 text-body text-neutral-900 dark:text-neutral-100"
      />
      <Pressable
        onPress={() => {
          if (!ready) return
          haptic('toggle')
          onSend()
        }}
        disabled={!ready}
        accessibilityRole="button"
        accessibilityLabel="Send"
        className={`h-[34px] w-[34px] items-center justify-center rounded-full ${
          ready ? 'bg-accent-600 dark:bg-accent-500' : 'bg-fill dark:bg-fill-dark'
        }`}
      >
        <Icon name="send" size={17} color={ready ? 'white' : undefined} weight="bold" />
      </Pressable>
    </View>
  )
}
