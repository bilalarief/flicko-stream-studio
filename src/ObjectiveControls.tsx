import { useState } from 'react'
import { ArrowRight, Check, Circle, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { NumberBox, Section } from './fields'
import { anchoredSize } from './geometry'
import {
  activeObjective,
  maxObjectives,
  objectivePresets,
  objectiveSize,
  objectiveTextLimit,
  uid,
  type ObjectiveLayer,
} from './model'
import { patch } from './store'
import './objectiveControls.css'

export function ObjectiveControls({ l, mobile = false }: { l: ObjectiveLayer; mobile?: boolean }) {
  const [draft, setDraft] = useState('')
  const active = activeObjective(l)
  const done = l.items.filter((i) => i.done).length
  function update(items: ObjectiveLayer['items'], preset = l.preset) {
    const previous = objectiveSize(l.preset, l.items.length)
    const next = objectiveSize(preset, items.length)
    const { x, y, w, h } = anchoredSize(l, (l.w * next.w) / previous.w, (l.h * next.h) / previous.h, false)
    const current = items.find((item) => item.id === active?.id && !item.done)
    patch(l.id, { x, y, w, h, items, preset, activeItem: current?.id })
  }
  function complete(id: string) {
    update(l.items.map((item) => (item.id === id ? { ...item, done: !item.done } : item)))
  }
  const controls = (
    <div className="objective-controls">
      <div className="objective-styles" role="group" aria-label="Objective style">
        {objectivePresets.map((preset) => (
          <button
            key={preset}
            data-style={preset}
            aria-pressed={l.preset === preset}
            onClick={() => update(l.items, preset)}
          >
            <i />
            {preset}
          </button>
        ))}
      </div>
      <div className="objective-summary">
        <span>
          {done} of {l.items.length} done
        </span>
        <button onClick={() => patch(l.id, { listCue: uid() })}>
          {active ? 'Show list' : 'Replay completion'}
        </button>
      </div>
      {l.items.map((item, i) => (
        <div className="objective-input" key={item.id}>
          <button
            title={item.done ? 'Reopen' : 'Mark done'}
            aria-label={(item.done ? 'Reopen' : 'Complete') + ' objective ' + (i + 1)}
            data-done={item.done}
            onClick={() => complete(item.id)}
          >
            {item.done ? <Check /> : <Circle />}
          </button>
          <input
            aria-label={'Objective ' + (i + 1)}
            placeholder={'Objective ' + (i + 1)}
            maxLength={objectiveTextLimit}
            value={item.text}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onChange={(e) =>
              patch(
                l.id,
                { items: l.items.map((t) => (t === item ? { ...t, text: e.target.value } : t)) },
                'item-' + item.id,
              )
            }
          />
          <button
            aria-label={'Activate objective ' + (i + 1)}
            title="Make active"
            disabled={item.done}
            aria-pressed={item.id === active?.id}
            onClick={() => patch(l.id, { activeItem: item.id })}
          >
            <ArrowRight />
          </button>
          <button
            aria-label={'Remove objective ' + (i + 1)}
            title="Remove"
            disabled={l.items.length === 1}
            onClick={() => update(l.items.filter((t) => t !== item))}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {l.items.length < maxObjectives ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.trim()) return
            update([...l.items, { id: uid(), text: draft.trim(), done: false }])
            setDraft('')
          }}
        >
          <input
            aria-label="New objective"
            placeholder="New objective"
            maxLength={objectiveTextLimit}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button className="outline" aria-label="Add objective" disabled={!draft.trim()}>
            <Plus />
            Add
          </button>
        </form>
      ) : (
        <small>Maximum {maxObjectives} objectives</small>
      )}
      <button
        className="outline"
        onClick={() =>
          active
            ? complete(active.id)
            : patch(l.id, { items: l.items.map((item) => ({ ...item, done: false })), activeItem: undefined })
        }
      >
        {active ? (
          <>
            <Check />
            Complete active
          </>
        ) : (
          <>
            <RotateCcw />
            Restart list
          </>
        )}
      </button>
      <NumberBox
        label="Auto focus delay"
        prefix="Auto focus after"
        value={l.focusDelay}
        min={1}
        max={30}
        suffix="s"
        change={(focusDelay) => patch(l.id, { focusDelay }, 'delay')}
      />
    </div>
  )
  const help = (
    <p>
      After each change, the full objective list appears briefly, then collapses to only the active objective
      after the auto-focus delay. Completing all objectives plays the block-reveal celebration animation.
    </p>
  )
  return mobile ? (
    <details>
      <summary>
        Objectives · {done}/{l.items.length} done
      </summary>
      {controls}
    </details>
  ) : (
    <Section title="Objectives" info={help}>
      {controls}
    </Section>
  )
}
