import { ObjectiveControls } from './ObjectiveControls'
import { MinimapControls } from './MinimapControls'
import { SubCountControls } from './SubCountControls'
import { MediaProperties } from './MediaControls'
import { useState } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  Copy,
  Eye,
  EyeOff,
  Group,
  Italic,
  Link2,
  Link2Off,
  LockKeyhole,
  MousePointer2,
  Play,
  RotateCw,
  Trash2,
  Ungroup,
} from 'lucide-react'
import { clamp, current, uid, fonts, shapes, type Layer, type ShapeLayer, type TextLayer } from './model'
import { editText } from './editText'
import { anchoredSize, bounds, translate } from './geometry'
import { duplicate, group, patch, showLayer, toggleLayer, remove, ungroup, useEditor } from './store'
import { IconButton, LayerIcon } from './ui'

import { NumberBox, Slider, Color, Section } from './fields'
function Transform({ l }: { l: Layer }) {
  const box = l.type === 'group' ? bounds(l) : l
  function dimension(prop: 'w' | 'h', v: number) {
    const factor = clamp(v / l[prop], 1 / Math.min(l.w, l.h), 20000 / Math.max(l.w, l.h))
    const width = l.ratio ? l.w * factor : prop === 'w' ? v : l.w
    const height = l.ratio ? l.h * factor : prop === 'h' ? v : l.h
    patch(l.id, anchoredSize(l, width, height, l.ratio), prop)
  }
  return (
    <Section title="Transform">
      <div className="pair">
        <NumberBox
          prefix="X"
          label="X position"
          value={box.x}
          change={(v) => patch(l.id, translate(l, v - box.x, 0), 'x')}
        />
        <NumberBox
          prefix="Y"
          label="Y position"
          value={box.y}
          change={(v) => patch(l.id, translate(l, 0, v - box.y), 'y')}
        />
      </div>
      {l.type !== 'group' && (
        <>
          <div className="pair">
            <NumberBox
              prefix="W"
              label="Width"
              min={1}
              max={20000}
              value={l.w}
              change={(v) => dimension('w', v)}
            />
            <IconButton
              label="Lock aspect ratio"
              aria-pressed={l.ratio}
              onClick={() => patch(l.id, { ratio: !l.ratio })}
            >
              {l.ratio ? <Link2 /> : <Link2Off />}
            </IconButton>
            <NumberBox
              prefix="H"
              label="Height"
              min={1}
              max={20000}
              value={l.h}
              change={(v) => dimension('h', v)}
            />
          </div>
          <div className="setting">
            <span>Rotation</span>
            <NumberBox
              prefix={<RotateCw />}
              label="Rotation"
              value={l.rotation}
              suffix="°"
              change={(v) => patch(l.id, { rotation: v }, 'rotation')}
            />
          </div>
          <Slider label="Opacity" value={l.opacity} change={(v) => patch(l.id, { opacity: v }, 'opacity')} />
        </>
      )}
    </Section>
  )
}
function Scaling({ l }: { l: Layer }) {
  const [amount, change] = useState(100)
  const labels = [
    'top left',
    'top',
    'top right',
    'left',
    'center',
    'right',
    'bottom left',
    'bottom',
    'bottom right',
  ]
  return (
    <Section title="Scale & anchor" collapsed>
      <div className="setting">
        Resize anchor
        <div className="anchors">
          {labels.map((label, anchor) => (
            <IconButton
              key={anchor}
              label={'Anchor ' + label}
              aria-pressed={l.anchor === anchor}
              onClick={() => patch(l.id, { anchor })}
            />
          ))}
        </div>
      </div>
      <div className="row">
        <NumberBox
          label="Scale"
          prefix="Scale"
          value={amount}
          change={change}
          min={1}
          max={1000}
          suffix="%"
        />
        <button
          className="outline"
          disabled={amount === 100}
          onClick={() => {
            const scale = clamp(amount / 100, 1 / Math.min(l.w, l.h), 20000 / Math.max(l.w, l.h))
            patch(l.id, anchoredSize(l, l.w * scale, l.h * scale, true))
            change(100)
          }}
        >
          Apply
        </button>
      </div>
    </Section>
  )
}
function TextProperties({ l }: { l: TextLayer }) {
  const update =
    <K extends keyof TextLayer>(key: K) =>
    (value: TextLayer[K]) =>
      patch(l.id, { [key]: value }, key)
  const alignIcons = { left: AlignLeft, center: AlignCenter, right: AlignRight }
  const verticalIcons = {
    start: AlignVerticalJustifyStart,
    center: AlignVerticalJustifyCenter,
    end: AlignVerticalJustifyEnd,
  }
  return (
    <>
      <Section title="Text">
        <textarea
          id="content"
          aria-label="Text content"
          value={l.content}
          maxLength={10000}
          rows={2}
          onChange={(e) => editText(l, e.target.value)}
        />
        <select
          aria-label="Font family"
          value={l.family}
          onChange={(e) => update('family')(e.target.value as TextLayer['family'])}
        >
          {Object.keys(fonts).map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
        <div className="row weights">
          <select
            aria-label="Font weight"
            value={l.weight}
            onChange={(e) => update('weight')(+e.target.value)}
          >
            {[
              'Thin',
              'Extra Light',
              'Light',
              'Regular',
              'Medium',
              'Semi Bold',
              'Bold',
              'Extra Bold',
              'Black',
            ].map((name, i) => (
              <option key={name} value={100 + i * 100}>
                {name}
              </option>
            ))}
          </select>
          <NumberBox
            label="Font size"
            suffix="px"
            min={1}
            max={2000}
            value={l.size}
            change={update('size')}
          />
          <IconButton
            label="Italic"
            aria-pressed={l.italic}
            onClick={() => patch(l.id, { italic: !l.italic })}
          >
            <Italic />
          </IconButton>
        </div>
        <div className="row">
          <div className="segments">
            {(Object.keys(alignIcons) as (keyof typeof alignIcons)[]).map((align) => {
              const Icon = alignIcons[align]
              return (
                <IconButton
                  key={align}
                  label={'Align ' + align}
                  aria-pressed={l.align === align}
                  onClick={() => patch(l.id, { align })}
                >
                  <Icon />
                </IconButton>
              )
            })}
          </div>
          <div className="segments">
            {(Object.keys(verticalIcons) as (keyof typeof verticalIcons)[]).map((vertical) => {
              const Icon = verticalIcons[vertical]
              return (
                <IconButton
                  key={vertical}
                  label={'Vertical ' + vertical}
                  aria-pressed={l.vertical === vertical}
                  onClick={() => patch(l.id, { vertical })}
                >
                  <Icon />
                </IconButton>
              )
            })}
          </div>
        </div>
        <Color label="Text color" value={l.color} change={update('color')} />
      </Section>
      <Section title="Spacing" collapsed>
        <div className="setting">
          Line height
          <NumberBox
            label="Line height"
            value={l.lineHeight}
            step={0.1}
            min={0.1}
            max={10}
            change={update('lineHeight')}
          />
        </div>
        <div className="setting">
          Letter spacing
          <NumberBox
            label="Letter spacing"
            suffix="px"
            value={l.tracking}
            min={-500}
            max={500}
            change={update('tracking')}
          />
        </div>
        <div className="setting">
          Padding
          <NumberBox
            label="Padding"
            suffix="px"
            value={l.padding}
            min={0}
            max={500}
            change={update('padding')}
          />
        </div>
        <select
          aria-label="Text sizing"
          value={l.wrap ? 'wrap' : 'auto'}
          onChange={(e) => editText(l, l.content, e.target.value === 'wrap')}
        >
          <option value="auto">Auto width</option>
          <option value="wrap">Word wrap</option>
        </select>
      </Section>
      <Section title="Outline & background" collapsed>
        <Color label="Outline" value={l.outline} change={update('outline')} />
        <div className="setting">
          Thickness
          <NumberBox
            label="Outline width"
            suffix="px"
            min={0}
            max={100}
            value={l.outlineWidth}
            change={update('outlineWidth')}
          />
        </div>
        <Color label="Background" value={l.background} change={update('background')} />
        <Slider label="Background" value={l.backgroundOpacity} change={update('backgroundOpacity')} />
      </Section>
    </>
  )
}
function ShapeProperties({ l }: { l: ShapeLayer }) {
  const update =
    <K extends keyof ShapeLayer>(key: K) =>
    (value: ShapeLayer[K]) =>
      patch(l.id, { [key]: value }, key)
  return (
    <>
      <Section title="Shape">
        <select
          aria-label="Shape type"
          value={l.kind}
          onChange={(e) => {
            const kind = e.target.value as ShapeLayer['kind']
            patch(l.id, {
              kind,
              ratio: kind === 'Circle',
              radius: 0,
              h: kind === 'Circle' ? l.w : kind === 'Line' ? 8 : l.kind === 'Line' ? 300 : l.h,
            })
          }}
        >
          {shapes.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <Color label="Fill" value={l.fill} change={update('fill')} rgb />
        <Slider label="Fill opacity" value={l.fillOpacity} change={update('fillOpacity')} />
        {['Rectangle', 'Line'].includes(l.kind) && (
          <div className="setting">
            Radius
            <NumberBox
              label="Radius"
              min={0}
              max={10000}
              suffix="px"
              value={l.radius}
              change={update('radius')}
            />
          </div>
        )}
      </Section>
      <Section title="Border">
        <Color label="Border color" value={l.stroke} change={update('stroke')} />
        <div className="setting">
          Thickness
          <NumberBox
            label="Thickness"
            min={0}
            max={500}
            suffix="px"
            value={l.thickness}
            change={update('thickness')}
          />
        </div>
      </Section>
    </>
  )
}
function Shadow({ l }: { l: Layer }) {
  const s = l.shadow
  const update =
    <K extends keyof typeof s>(key: K) =>
    (value: (typeof s)[K]) =>
      patch(l.id, { shadow: { ...s, [key]: value } }, 'shadow' + key)
  return (
    <Section title="Shadow" collapsed>
      <Color label="Shadow" value={s.color} change={update('color')} />
      <Slider label="Shadow" value={s.opacity} change={update('opacity')} />
      <div className="setting">
        Blur
        <NumberBox label="Shadow blur" suffix="px" min={0} max={200} value={s.blur} change={update('blur')} />
      </div>
      <div className="row">
        <NumberBox label="Shadow X" prefix="X" value={s.x} change={update('x')} />
        <NumberBox label="Shadow Y" prefix="Y" value={s.y} change={update('y')} />
      </div>
    </Section>
  )
}
export function Inspector() {
  const { project, selection } = useEditor()
  const [tab, setTab] = useState<'design' | 'animation'>('design')
  const items = current(project).layers.filter((l) => selection.includes(l.id)),
    l = items[0]
  const single = items.length === 1
  return (
    <aside className="inspector">
      <div className="heading">
        <h2>Properties</h2>
        <span className="spacer" />
        <IconButton label="Duplicate" disabled={!l} onClick={() => duplicate()}>
          <Copy />
        </IconButton>
        <IconButton label="Delete" disabled={!items.some((a) => !a.locked)} onClick={remove}>
          <Trash2 />
        </IconButton>
      </div>
      {!l ? (
        <div className="empty">
          <MousePointer2 />
          Select a layer to edit its properties.
        </div>
      ) : !single ? (
        <section className="section">
          <h2>{items.length} layers selected</h2>
          <button
            className="outline"
            disabled={items.some((a) => a.locked || a.type === 'group')}
            onClick={group}
          >
            <Group />
            Group layers
          </button>
        </section>
      ) : (
        <div className="scroll" key={l.id}>
          <div className="identity">
            <label className="field">
              <LayerIcon l={l} />
              <input
                aria-label="Layer name"
                disabled={l.locked}
                maxLength={120}
                defaultValue={l.name}
                key={l.name}
                onFocus={(e) => e.target.select()}
                onBlur={(e) => {
                  const name = e.target.value.trim() || l.name
                  e.target.value = name
                  if (name !== l.name) patch(l.id, { name })
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
            </label>
            <IconButton label="Layer visibility" onClick={() => toggleLayer(l)}>
              {l.visible ? <Eye /> : <EyeOff />}
            </IconButton>
          </div>
          {l.locked ? (
            <section className="section">
              <button className="outline" onClick={() => patch(l.id, { locked: false })}>
                <LockKeyhole />
                Unlock layer
              </button>
            </section>
          ) : (
            <>
              <div className="inspector-tabs" role="tablist" aria-label="Inspector mode">
                <button
                  role="tab"
                  aria-selected={tab === 'design'}
                  className={tab === 'design' ? 'active' : ''}
                  onClick={() => setTab('design')}
                >
                  Design
                </button>
                <button
                  role="tab"
                  aria-selected={tab === 'animation'}
                  className={tab === 'animation' ? 'active' : ''}
                  onClick={() => setTab('animation')}
                >
                  Animation
                </button>
              </div>
              {tab === 'animation' ? (
                <Section title="Entrance animation">
                  <select
                    aria-label="Animation preset"
                    value={l.entrance?.preset ?? 'none'}
                    onChange={(e) => {
                      const value = e.target.value
                      patch(l.id, {
                        entrance:
                          value === 'none'
                            ? undefined
                            : {
                                preset: value as 'dither' | 'fade',
                                duration: l.entrance?.duration ?? (value === 'fade' ? 600 : 900),
                                cue: uid(),
                              },
                      })
                    }}
                  >
                    <option value="none">None</option>
                    <option value="dither">Dither wave</option>
                    <option value="fade">Fade animation</option>
                  </select>
                  {l.entrance && (
                    <>
                      <NumberBox
                        label="Animation duration"
                        prefix="Duration"
                        suffix="ms"
                        min={200}
                        max={4000}
                        step={50}
                        value={l.entrance.duration}
                        change={(duration) =>
                          patch(l.id, { entrance: { ...l.entrance!, duration } }, 'duration')
                        }
                      />
                      <button className="outline" onClick={() => showLayer(l)}>
                        <Play />
                        {l.visible ? 'Replay animation' : 'Show overlay'}
                      </button>
                    </>
                  )}
                </Section>
              ) : (
                <>
                  {l.type === 'objectives' && <ObjectiveControls key={l.id} l={l} />}
                  {l.type === 'minimapHud' && <MinimapControls key={l.id} l={l} />}
                  {l.type === 'subCount' && <SubCountControls key={l.id} l={l} />}
                  <Transform l={l} />
                  {l.trim && (
                    <button className="outline" onClick={() => patch(l.id, { trim: undefined })}>
                      Reset crop
                    </button>
                  )}
                  {l.type === 'text' ? (
                    <TextProperties l={l} />
                  ) : l.type === 'shape' ? (
                    <ShapeProperties l={l} />
                  ) : l.type === 'media' ? (
                    <MediaProperties l={l} />
                  ) : l.type === 'minimapHud' || l.type === 'objectives' || l.type === 'subCount' ? null : (
                    <section className="section">
                      <button className="outline" onClick={ungroup}>
                        <Ungroup />
                        Ungroup to edit layers
                      </button>
                    </section>
                  )}
                  {l.type !== 'group' && <Shadow l={l} />}
                  {l.type !== 'group' && <Scaling l={l} />}
                </>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  )
}
