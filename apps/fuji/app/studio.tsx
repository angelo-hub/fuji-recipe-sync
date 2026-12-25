import { LIBRARY_MAX } from '@fuji-sync/recipes'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  isQuickPick,
  NO_MESSAGES,
  STUDIO,
  STUDIO_STARTERS,
  assistantMode,
  currentDraft,
  useAssistant,
  type ChatMessage,
} from '@/lib/assistant'
import { useCamera } from '@/lib/camera'
import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { useThemeColors } from '@/lib/theme'
import { showToast } from '@/lib/toast'
import {
  AssistantAvatar,
  AssistantBubble,
  Composer,
  DraftCard,
  EngineBadge,
  ModelNote,
  Suggestions,
  TypingBubble,
  UserBubble,
} from '@/ui/Assistant'

// The studio: the assistant writes new recipes. It knows your library and the
// starter recipes, starts from the closest one and changes what differs, and
// shows the whole recipe before anything is saved. Follow-ups refine the
// current draft; Add to library saves it (with where it came from).
// Opened with a `prompt` from one of the app's quick picks, it sends that straight
// away; any other prompt (a link from outside) waits in the message box.

const FOLLOW_UPS = ['Warmer', 'More contrast', 'Softer', 'Give it another name']

export default function StudioScreen(): React.JSX.Element {
  const { prompt } = useLocalSearchParams<{ prompt?: string }>()
  const router = useRouter()
  const { tint } = useThemeColors()
  const insets = useSafeAreaInsets()
  const camera = useCamera((s) => s.camera)
  const status = useAssistant((s) => s.status)
  const busy = useAssistant((s) => s.busy)
  const activity = useAssistant((s) => s.activity)
  const messages = useAssistant((s) => s.chats[STUDIO] ?? NO_MESSAGES)
  const libraryCount = useLibrary((s) => s.items.length)
  const [input, setInput] = useState('')
  // Where each added draft went, so its card can open it.
  const [added, setAdded] = useState<Record<string, string>>({})
  const scroll = useRef<ScrollView>(null)
  const sentPrompt = useRef(false)

  useEffect(() => {
    void useAssistant.getState().refresh()
  }, [])

  useEffect(() => {
    if (sentPrompt.current || prompt === undefined || status === 'checking') return
    sentPrompt.current = true
    if (isQuickPick(prompt, camera)) void useAssistant.getState().askStudio(prompt, camera)
    else setInput(prompt)
  }, [prompt, status, camera])

  const send = (text: string): void => {
    if (text.trim() === '' || busy) return
    setInput('')
    void useAssistant.getState().askStudio(text, camera)
  }

  const add = (m: ChatMessage): void => {
    const draft = m.draft
    if (draft === undefined) return
    const lib = useLibrary.getState()
    // Only a library recipe the draft really started from; a stock or starter of the same name isn't one.
    const source =
      draft.basedOnId !== undefined ? lib.items.find((i) => i.id === draft.basedOnId) : undefined
    const id = lib.create(draft.recipe, {
      author: 'assistant',
      note: m.text,
      ...(source !== undefined ? { from: { id: source.id, name: source.recipe.name } } : {}),
    })
    if (id === null) {
      showToast(`The library is full (${LIBRARY_MAX} recipes)`, 'error')
      return
    }
    useAssistant.getState().settle(STUDIO, m.id, 'added')
    setAdded((a) => ({ ...a, [m.id]: id }))
    haptic('success')
  }

  const mode = assistantMode(status)
  const draft = currentDraft(messages)
  const last = messages[messages.length - 1]
  const showFollowUps = !busy && last?.draft !== undefined && last.outcome === undefined

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Studio',
          headerRight: () =>
            messages.length > 0 ? (
              <Pressable
                onPress={() => {
                  useAssistant.getState().clear(STUDIO)
                  setAdded({})
                }}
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
          <View className="flex-row items-center gap-3 rounded-3xl bg-card p-3 pr-3 shadow-soft dark:bg-card-dark">
            <AssistantAvatar size={44} />
            <View className="flex-1">
              <Text className="text-headline text-neutral-900 dark:text-neutral-100">
                Write a new recipe
              </Text>
              <Text
                className="text-footnote text-neutral-500 dark:text-neutral-400"
                numberOfLines={2}
              >
                Knows your {libraryCount} recipes and the starters, for your {camera.name}
              </Text>
            </View>
            <EngineBadge />
          </View>

          <ModelNote />

          <View className="h-1" />

          <AssistantBubble
            below={
              messages.length === 0 && prompt === undefined ? (
                <Suggestions items={STUDIO_STARTERS} onPick={send} />
              ) : undefined
            }
          >
            {mode === 'model'
              ? "Describe the look you're after, a mood, a place, a film stock. I'll start from the closest recipe you have and write a new one."
              : "Describe the look you're after. I'll start from the closest recipe you have and adjust it (warmer, softer, more grain, black and white…)."}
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
                  m.draft !== undefined ? (
                    <View className="gap-2">
                      <DraftCard
                        draft={m.draft}
                        outcome={m.outcome}
                        onAdd={() => add(m)}
                        onDismiss={() => useAssistant.getState().settle(STUDIO, m.id, 'dismissed')}
                      />
                      {added[m.id] !== undefined ? (
                        <Pressable
                          onPress={() =>
                            router.push({ pathname: '/recipe/[id]', params: { id: added[m.id]! } })
                          }
                          hitSlop={8}
                          accessibilityRole="button"
                          className="self-start px-2"
                        >
                          <Text className="text-footnote font-semibold" style={{ color: tint }}>
                            Open {m.draft.recipe.name}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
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
              <Suggestions
                items={mode === 'model' ? FOLLOW_UPS : FOLLOW_UPS.slice(0, 3)}
                onPick={send}
              />
            </View>
          ) : null}
        </ScrollView>

        <View className="px-3 pt-2" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
          <Composer
            value={input}
            onChange={setInput}
            onSend={() => send(input)}
            busy={busy}
            placeholder={draft !== undefined ? 'Refine this recipe…' : 'Describe a look…'}
          />
        </View>
      </KeyboardAvoidingView>
    </>
  )
}
