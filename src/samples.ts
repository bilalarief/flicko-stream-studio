import {
  makeMinimap,
  makeObjectives,
  makeSubCount,
  makeText,
  objectiveSize,
  subCountDimensions,
  uid,
  type Project,
  type Scene,
  type TextLayer,
} from './model'

function title(content: string, props: Partial<TextLayer>): TextLayer {
  return {
    ...makeText(content),
    name: 'Title',
    family: 'Bricolage Grotesque',
    size: 164,
    weight: 800,
    tracking: -2,
    italic: true,
    wrap: false,
    lineHeight: 1.02,
    x: 260,
    w: 1400,
    y: 380,
    h: 180,
    ...props,
  }
}

export function sampleProject(): Project {
  const main: Scene = {
    id: uid(),
    name: 'Main Stream',
    layers: [
      {
        ...makeObjectives(),
        preset: 'Pasar',
        ...objectiveSize('Pasar', 4),
        x: 42,
        y: 42,
        entrance: { preset: 'fade', duration: 600, cue: uid() },
      },
      {
        ...makeSubCount(),
        preset: 'Pasar',
        tone: 'calm',
        size: 'standard',
        ...subCountDimensions('Pasar', 'calm', 'standard'),
        x: 1534,
        y: 42,
        entrance: { preset: 'fade', duration: 600, cue: uid() },
      },
      {
        ...makeMinimap(),
        x: 24,
        y: 732,
        entrance: { preset: 'fade', duration: 600, cue: uid() },
      },
    ],
  }
  const start: Scene = {
    id: uid(),
    name: 'Starting Soon',
    layers: [
      title('STARTING SOON', {
        name: 'Starting',
        x: 260,
        y: 390,
        w: 1400,
        h: 170,
        size: 148,
        entrance: { preset: 'fade', duration: 650, cue: uid() },
      }),
      {
        ...makeText('The stream will begin shortly'),
        name: 'Subtitle',
        wrap: true,
        x: 420,
        w: 1080,
        y: 575,
        h: 68,
        size: 38,
        weight: 500,
        tracking: 1,
        opacity: 82,
        entrance: { preset: 'fade', duration: 750, cue: uid() },
      },
    ],
  }
  return {
    version: 1,
    name: 'IRL Stream',
    active: main.id,
    scenes: [main, start],
  }
}
