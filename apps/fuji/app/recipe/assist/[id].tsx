import type { AgentProposal } from '@fuji-sync/recipes'
import { Stack, useLocalSearchParams } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'

import { assistantMode, statusNote, useAssistant, type ChatMessage } from '@/lib/assistant'
import { useCamera } from '@/lib/camera'
import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { useThemeColors } from '@/lib/theme'
import { showToast } from '@/lib/toast'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { Chip } from '@/ui/Chip'
import { EmptyState } from '@/ui/EmptyState'
import { Icon } from '@/ui/Icon'

// Chat with the on-device assistant about one recipe. Each answer that changes
// settings shows the change; Apply saves it as a new version of this recipe,
// Fork saves it as a new recipe and leaves this one alone. The model runs on
// the phone (Apple Intelligence or Gemini Nano); without one, basic rules answer.

const STARTERS = [
  'A bit warmer',
  'Less contrast, faded shadows',
  'More film grain',
  'Softer and dreamier',
  'Make it black and white',
]

function ProposalCard({
  proposal,
  outcome,
  onApply,
  onFork,
  onDismiss,
}: {
  proposal: AgentProposal
  outcome: ChatMessage['outcome']
  onApply: () => void
  onFork: () => void
  onDismiss: () => void
}): React.JSX.Element {
  return (
    <View className="gap-3 rounded-2xl bg-fill p-3 dark:bg-fill-dark">
      {proposal.changes.map((c) => (
        <View key={c.label} className="flex-row items-baseline justify-between gap-3">
          <Text className="text-subhead text-neutral-600 dark:text-neutral-400">{c.label}</Text>
          <Text className="flex-shrink text-right text-subhead text-neutral-900 dark:text-neutral-100">
            <Text className="text-neutral-500 line-through dark:text-neutral-500">
              {c.from || '—'}
            </Text>
            {'  '}
            <Text className="font-semibold">{c.to || 'not used'}</Text>
          </Text>
        </View>
      ))}
      {proposal.notes.map((n) => (
        <Text key={n} className="text-footnote text-neutral-500 dark:text-neutral-400">
          {n}
        </Text>
      ))}
      {outcome === undefined ? (
        <View className="flex-row flex-wrap gap-2">
          <Button title="Apply" onPress={onApply} />
          <Button title="Save as fork" variant="secondary" onPress={onFork} />
          <Button title="Dismiss" variant="ghost" onPress={onDismiss} />
        </View>
      ) : (
        <Text className="text-footnote font-semibold text-neutral-500 dark:text-neutral-400">
          {outcome === 'applied'
            ? 'Applied as a new version'
            : outcome === 'forked'
              ? 'Saved as a new recipe'
              : 'Dismissed'}
        </Text>
      )}
    </View>
  )
}

function Bubble({ message, children }: { message: ChatMessage; children?: React.ReactNode }) {
  const mine = message.role === 'user'
  return (
    <View className={`max-w-[88%] gap-2 ${mine ? 'self-end' : 'self-start'}`}>
      <View
        className={`rounded-2xl px-3.5 py-2.5 ${
          mine ? 'bg-accent-600 dark:bg-accent-500' : 'bg-card shadow-soft dark:bg-card-dark'
        }`}
      >
        <Text
          className={`text-body ${
            mine
              ? 'text-white'
              : message.error === true
                ? 'text-red-600 dark:text-red-400'
                : 'text-neutral-900 dark:text-neutral-100'
          }`}
        >
          {message.text}
        </Text>
      </View>
      {children}
    </View>
  )
}

export default function AssistantScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { placeholder, tint } = useThemeColors()
  const item = useLibrary((s) => s.items.find((i) => i.id === id))
  const camera = useCamera((s) => s.camera)
  const status = useAssistant((s) => s.status)
  const backend = useAssistant((s) => s.backend)
  const progress = useAssistant((s) => s.progress)
  const busy = useAssistant((s) => s.busy)
  const messages = useAssistant((s) => s.chats[id] ?? [])
  const [input, setInput] = useState('')
  const scroll = useRef<ScrollView>(null)

  useEffect(() => {
    void useAssistant.getState().refresh()
  }, [])

  if (item === undefined) {
    return <EmptyState icon="film" title="Recipe not found" body="It may have been deleted." />
  }

  const send = (text: string): void => {
    if (text.trim() === '' || busy) return
    setInput('')
    void useAssistant.getState().ask(item.id, item.recipe, text, camera)
  }

  const settle = (m: ChatMessage, outcome: NonNullable<ChatMessage['outcome']>): void =>
    useAssistant.getState().settle(item.id, m.id, outcome)

  const apply = (m: ChatMessage): void => {
    if (m.proposal === undefined) return
    useLibrary.getState().update(item.id, m.proposal.recipe, { author: 'assistant', note: m.text })
    settle(m, 'applied')
    haptic('success')
    showToast('Saved as a new version', 'success')
  }

  const fork = (m: ChatMessage): void => {
    if (m.proposal === undefined) return
    const newId = useLibrary.getState().fork(item.id, m.proposal.recipe, {
      author: 'assistant',
      note: m.text,
    })
    if (newId === null) {
      showToast('The library is full (32 recipes)', 'error')
      return
    }
    settle(m, 'forked')
    haptic('success')
    showToast(
      `Saved as "${useLibrary.getState().get(newId)?.recipe.name ?? 'a new recipe'}"`,
      'success',
    )
  }

  const mode = assistantMode(status)
  const note = statusNote(status, backend)

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Assistant',
          headerRight: () =>
            messages.length > 0 ? (
              <Pressable
                onPress={() => useAssistant.getState().clear(item.id)}
                hitSlop={12}
                accessibilityRole="button"
              >
                <Text className="text-body" style={{ color: tint }}>
                  Clear
                </Text>
              </Pressable>
            ) : null,
        }}
      />
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}
      >
        <ScrollView
          ref={scroll}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-4 p-4 pb-6"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        >
          <Card>
            <View className="flex-row items-center gap-3">
              <Icon name="sparkles" size={22} color={tint} />
              <View className="flex-1">
                <Text className="text-headline text-neutral-900 dark:text-neutral-100">
                  {item.recipe.name}
                </Text>
                <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                  {mode === 'model'
                    ? `${backend}, on this phone`
                    : status === 'checking'
                      ? 'Checking for an on-device model…'
                      : 'Basic suggestions, on this phone'}
                </Text>
              </View>
            </View>
            {note !== undefined ? (
              <Text className="text-footnote text-neutral-600 dark:text-neutral-400">{note}</Text>
            ) : null}
            {status === 'downloadable' ? (
              <Button
                title={`Download ${backend}`}
                variant="secondary"
                onPress={() =>
                  void useAssistant
                    .getState()
                    .download()
                    .catch((e: unknown) =>
                      showToast(
                        `Download failed: ${e instanceof Error ? e.message : String(e)}`,
                        'error',
                      ),
                    )
                }
              />
            ) : null}
            {progress !== undefined ? (
              <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                Downloading… {Math.round(progress * 100)}%
              </Text>
            ) : null}
          </Card>

          {messages.length === 0 ? (
            <View className="gap-2">
              <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                Describe the look you want. Changes are shown before anything is saved.
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {STARTERS.map((s) => (
                  <Chip key={s} label={s} onPress={() => send(s)} />
                ))}
              </View>
            </View>
          ) : null}

          {messages.map((m) => (
            <Bubble key={m.id} message={m}>
              {m.proposal !== undefined ? (
                <ProposalCard
                  proposal={m.proposal}
                  outcome={m.outcome}
                  onApply={() => apply(m)}
                  onFork={() => fork(m)}
                  onDismiss={() => settle(m, 'dismissed')}
                />
              ) : null}
            </Bubble>
          ))}
          {busy ? (
            <View className="flex-row items-center gap-2 self-start px-2">
              <ActivityIndicator size="small" />
              <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                Thinking…
              </Text>
            </View>
          ) : null}
        </ScrollView>

        <View className="flex-row items-end gap-2 border-t border-neutral-200 bg-canvas px-4 py-3 dark:border-neutral-800 dark:bg-canvas-dark">
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Warmer, less contrast, more grain…"
            placeholderTextColor={placeholder}
            multiline
            onSubmitEditing={() => send(input)}
            submitBehavior="submit"
            returnKeyType="send"
            className="max-h-[120px] flex-1 rounded-2xl bg-card px-3.5 py-2.5 text-body text-neutral-900 dark:bg-card-dark dark:text-neutral-100"
          />
          <Pressable
            onPress={() => send(input)}
            disabled={busy || input.trim() === ''}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Send"
            className={busy || input.trim() === '' ? 'opacity-40' : ''}
          >
            <Icon name="send" size={32} color={tint} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </>
  )
}
