import { needsAdapting, summary, type Film } from '@fuji-sync/recipes'
import { Stack, useLocalSearchParams } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  NO_MESSAGES,
  STARTERS,
  adaptPrompt,
  assistantMode,
  isQuickPick,
  isStale,
  useAssistant,
  type ChatMessage,
} from '@/lib/assistant'
import { useCamera } from '@/lib/camera'
import { haptic } from '@/lib/haptics'
import { sourceOf, useLibrary } from '@/lib/library'
import { useThemeColors } from '@/lib/theme'
import { showToast } from '@/lib/toast'
import {
  AssistantBubble,
  Composer,
  EngineBadge,
  ModelNote,
  ProposalCard,
  Suggestions,
  TypingBubble,
  UserBubble,
} from '@/ui/Assistant'
import { EmptyState } from '@/ui/EmptyState'
import { FilmSwatch } from '@/ui/FilmSwatch'

// Chat with the on-device assistant about one recipe. Each answer that changes
// settings shows the change; Apply saves it as a new version of this recipe,
// Save as fork saves it as a new recipe and leaves this one alone. The model
// runs on the phone (Apple Intelligence or Gemini Nano); without one, basic
// rules answer. Opened with a quick-pick `prompt`, it sends that straight away;
// any other prompt (a link from outside) waits in the message box.

/** Offered after an applied change, when a model can follow the conversation. */
const FOLLOW_UPS = ['A little more', 'Tone it down', 'Cooler instead']

/** The recipe being discussed and which engine answers, pinned above the chat. */
function ContextBar({
  film,
  name,
  detail,
}: {
  film: Film
  name: string
  detail: string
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
      <EngineBadge />
    </View>
  )
}

export default function AssistantScreen(): React.JSX.Element {
  const { id, prompt } = useLocalSearchParams<{ id: string; prompt?: string }>()
  const { tint } = useThemeColors()
  const insets = useSafeAreaInsets()
  const item = useLibrary((s) => s.items.find((i) => i.id === id))
  const camera = useCamera((s) => s.camera)
  const status = useAssistant((s) => s.status)
  const busy = useAssistant((s) => s.busy)
  const activity = useAssistant((s) => s.activity)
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
    if (isQuickPick(prompt, camera))
      void useAssistant.getState().ask(item.id, item.recipe, prompt, camera)
    else setInput(prompt)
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
    if (m.proposal === undefined || isStale(m, item.recipe, item.adaptedFor)) return
    useLibrary.getState().update(item.id, m.proposal.recipe, {
      author: 'assistant',
      note: m.text,
      adaptedFor: m.proposal.adaptedFor ?? m.baseAdaptedFor ?? null,
    })
    settle(m, 'applied')
    haptic('success')
  }

  const fork = (m: ChatMessage): void => {
    if (m.proposal === undefined) return
    const newId = useLibrary.getState().fork(item.id, m.proposal.recipe, {
      author: 'assistant',
      note: m.text,
      adaptedFor: m.proposal.adaptedFor ?? m.baseAdaptedFor ?? null,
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
  const last = messages[messages.length - 1]
  const showFollowUps =
    !busy && mode === 'model' && last?.role === 'assistant' && last.outcome === 'applied'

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
          />

          <ModelNote />

          <View className="h-1" />

          <AssistantBubble
            below={
              messages.length === 0 && prompt === undefined ? (
                <Suggestions
                  items={
                    needsAdapting(item.recipe, camera, sourceOf(item, camera))
                      ? [adaptPrompt(camera), ...STARTERS]
                      : STARTERS
                  }
                  onPick={send}
                />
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
                {...(m.sources !== undefined ? { sources: m.sources } : {})}
                below={
                  m.proposal !== undefined ? (
                    <ProposalCard
                      proposal={m.proposal}
                      outcome={m.outcome}
                      stale={isStale(m, item.recipe, item.adaptedFor)}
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

          {busy ? <TypingBubble {...(activity !== undefined ? { activity } : {})} /> : null}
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
