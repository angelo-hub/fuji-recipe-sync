import { summary, type Film } from '@fuji-sync/recipes'
import { Stack, useLocalSearchParams } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  NO_MESSAGES,
  STARTERS,
  assistantMode,
  statusNote,
  useAssistant,
  type ChatMessage,
} from '@/lib/assistant'
import { useCamera } from '@/lib/camera'
import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { useThemeColors } from '@/lib/theme'
import { showToast } from '@/lib/toast'
import {
  AssistantBubble,
  Composer,
  ProposalCard,
  Suggestions,
  TypingBubble,
  UserBubble,
} from '@/ui/Assistant'
import { EmptyState } from '@/ui/EmptyState'
import { FilmSwatch } from '@/ui/FilmSwatch'
import { Icon } from '@/ui/Icon'

// Chat with the on-device assistant about one recipe. Each answer that changes
// settings shows the change; Apply saves it as a new version of this recipe,
// Save as fork saves it as a new recipe and leaves this one alone. The model
// runs on the phone (Apple Intelligence or Gemini Nano); without one, basic
// rules answer. Opened with a `prompt`, it sends that straight away.

/** Offered after an applied change, when a model can follow the conversation. */
const FOLLOW_UPS = ['A little more', 'Tone it down', 'Cooler instead']

/** The recipe being discussed and which engine answers, pinned above the chat. */
function ContextBar({
  film,
  name,
  detail,
  engine,
  live,
}: {
  film: Film
  name: string
  detail: string
  engine: string
  live: boolean
}): React.JSX.Element {
  return (
    <View className="flex-row items-center gap-3 rounded-3xl bg-card p-2.5 pr-3 shadow-soft dark:bg-card-dark">
      <FilmSwatch film={film} size={44} />
      <View className="flex-1">
        <Text className="text-headline text-neutral-900 dark:text-neutral-100" numberOfLines={1}>
          {name}
        </Text>
        <Text className="text-footnote text-neutral-500 dark:text-neutral-400" numberOfLines={1}>
          {detail}
        </Text>
      </View>
      <View className="flex-row items-center gap-1.5 rounded-full bg-fill px-2.5 py-1 dark:bg-fill-dark">
        <View className={`h-1.5 w-1.5 rounded-full ${live ? 'bg-green-500' : 'bg-neutral-400'}`} />
        <Text className="text-caption font-semibold text-neutral-600 dark:text-neutral-300">
          {engine}
        </Text>
      </View>
    </View>
  )
}

export default function AssistantScreen(): React.JSX.Element {
  const { id, prompt } = useLocalSearchParams<{ id: string; prompt?: string }>()
  const { tint, system } = useThemeColors()
  const insets = useSafeAreaInsets()
  const item = useLibrary((s) => s.items.find((i) => i.id === id))
  const camera = useCamera((s) => s.camera)
  const status = useAssistant((s) => s.status)
  const backend = useAssistant((s) => s.backend)
  const progress = useAssistant((s) => s.progress)
  const busy = useAssistant((s) => s.busy)
  const messages = useAssistant((s) => s.chats[id] ?? NO_MESSAGES)
  const [input, setInput] = useState('')
  const scroll = useRef<ScrollView>(null)
  const sentPrompt = useRef(false)

  useEffect(() => {
    void useAssistant.getState().refresh()
  }, [])

  // A quick pick from the recipe screen is sent once, after the model status is
  // known, so it goes to the model when there is one.
  useEffect(() => {
    if (sentPrompt.current || prompt === undefined || item === undefined || status === 'checking')
      return
    sentPrompt.current = true
    void useAssistant.getState().ask(item.id, item.recipe, prompt, camera)
  }, [prompt, item, status, camera])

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
  const engine = mode === 'model' ? backend : status === 'checking' ? 'Checking…' : 'Basic'
  const last = messages[messages.length - 1]
  const showFollowUps =
    !busy && mode === 'model' && last?.role === 'assistant' && last.outcome === 'applied'

  const download = (): void =>
    void useAssistant
      .getState()
      .download()
      .catch((e: unknown) =>
        showToast(`Download failed: ${e instanceof Error ? e.message : String(e)}`, 'error'),
      )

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
                  New chat
                </Text>
              </Pressable>
            ) : null,
        }}
      />
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 44 : 0}
      >
        <ScrollView
          ref={scroll}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerClassName="gap-3 px-4 pb-4 pt-2"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        >
          <ContextBar
            film={item.recipe.film}
            name={item.recipe.name}
            detail={summary(item.recipe)}
            engine={engine}
            live={mode === 'model'}
          />

          {note !== undefined || progress !== undefined ? (
            <View className="flex-row items-start gap-2 px-2">
              <Icon name="info" size={14} color={system('gray')} />
              <View className="flex-1 gap-1">
                {note !== undefined ? (
                  <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                    {note}
                  </Text>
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
          ) : null}

          <View className="h-1" />

          <AssistantBubble
            below={
              messages.length === 0 && prompt === undefined ? (
                <Suggestions items={STARTERS} onPick={send} />
              ) : undefined
            }
          >
            {`Hi! Tell me how you'd like ${item.recipe.name} to look and I'll suggest the settings. Nothing changes until you apply it.`}
          </AssistantBubble>

          {messages.map((m, i) =>
            m.role === 'user' ? (
              <UserBubble key={m.id} text={m.text} />
            ) : (
              <AssistantBubble
                key={m.id}
                error={m.error === true}
                avatar={messages[i + 1]?.role !== 'assistant'}
                below={
                  m.proposal !== undefined ? (
                    <ProposalCard
                      proposal={m.proposal}
                      outcome={m.outcome}
                      onApply={() => apply(m)}
                      onFork={() => fork(m)}
                      onDismiss={() => settle(m, 'dismissed')}
                    />
                  ) : undefined
                }
              >
                {m.text}
              </AssistantBubble>
            ),
          )}

          {busy ? <TypingBubble /> : null}
          {showFollowUps ? (
            <View className="pl-9">
              <Suggestions items={FOLLOW_UPS} onPick={send} />
            </View>
          ) : null}
        </ScrollView>

        <View className="px-3 pt-2" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
          <Composer
            value={input}
            onChange={setInput}
            onSend={() => send(input)}
            busy={busy}
            placeholder={
              mode === 'model' ? 'Describe a look…' : 'Warmer, less contrast, more grain…'
            }
          />
        </View>
      </KeyboardAvoidingView>
    </>
  )
}
