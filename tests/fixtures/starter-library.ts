import { defaults, type Article, type Block, type Library } from '../../frontend/src/model.ts'

function entry(id: string, title: string, summary: string, cover: string, tag: string, content: string[], progress = 0): Article {
  const blocks: Block[] = content.map((text) => text.startsWith('# ')
    ? { kind: 'heading', text: text.slice(2) }
    : { kind: 'paragraph', text })
  const offset = ['lemon', 'slow', 'kyoto', 'coast', 'alpine'].indexOf(cover)
  return {
    id, title, summary, cover, source: 'PocketWeb Journal', url: '', blocks, tags: [tag],
    collections: [tag === 'Travel' || tag === 'Outdoors' ? 'travel' : tag === 'Recipes' ? 'kitchen' : 'weekend'],
    favorite: cover === 'alpine', archived: false, progress, savedAt: 1780336800000 - offset * 86400000,
    lastRead: progress ? 1780336800000 - offset * 86400000 : 0, omitted: 0
  }
}

export function sampleLibrary(): Library {
  return {
    settings: { ...defaults }, assets: [],
    collections: [
      { id: 'weekend', name: 'Weekend reads', color: 0 },
      { id: 'kitchen', name: 'In the kitchen', color: 1 },
      { id: 'travel', name: 'Travel plans', color: 2 }
    ],
    articles: [
      entry('coast', 'A slow road down the Pacific Coast',
        'Cliffside roads, pockets of fog, and the pleasure of taking the long way.', 'coast', 'Travel', [
          'A coastal road trip rewards a loose plan. Fog can hang over the headlands well past breakfast, a small bakery might sell out by noon, and the best stop on your route may be a turnout you never marked on a map.',
          '# Start near the water',
          'Pack a layer you can put on without getting out of the car. At your first public overlook, spend a few minutes watching the waves and noticing which way the wind is moving. It is a better introduction to the coast than a full morning of driving.',
          'Save your route and lodging details before leaving town. Include a written address and a phone number alongside the map pin. Download the area map in your navigation app and give yourself enough fuel to reach the next town without depending on opening hours.',
          '# Make room for detours',
          'Choose one short walk for the morning and a town for lunch. Leave the afternoon open. At cliff edges, use the designated viewing areas and let the weather set the pace. Check local warning signs and posted tide information before heading down to a beach.',
          'On the way back, stop somewhere you saw on the way out. The same stretch of water can feel entirely different in afternoon light.'
        ], 42),
      entry('lemon', 'Lemony weeknight pasta',
        'A bright, silky pasta you can put on the table in 20 minutes.', 'lemon', 'Recipes', [
          'This easy lemon pasta makes two generous servings. Get every ingredient ready before draining the pasta so the hot water and cheese can emulsify while the pan is warm.',
          '# What you need',
          '200 g spaghetti, 1 unwaxed lemon, 45 g finely grated Parmesan, 2 tablespoons butter, a small handful of basil, salt, and black pepper.',
          '# Make it',
          'Boil the spaghetti in salted water until just shy of al dente. Scoop out a mug of the cloudy water before you drain it.',
          'Melt the butter in a large skillet over low heat. Stir in the lemon zest, the juice from half the lemon, and a splash of pasta water. Add the pasta and toss until glossy.',
          'Take the pan off the heat and add the Parmesan a little at a time, tossing after each addition. Add more pasta water in small splashes if the sauce tightens. Taste for salt and finish with torn basil, pepper, and another squeeze of lemon.'
        ]),
      entry('slow', 'The quiet art of doing one thing',
        'A small case for reclaiming your attention, one ordinary moment at a time.', 'slow', 'Lifestyle', [
          'The easiest time to practice giving something your full attention is when the stakes are low. Making coffee, walking to the shops, or reading the first few pages of a book all work.',
          '# Pick a stopping point',
          'Before you begin, choose a natural end to the activity. It could be the last sip, a particular corner, or the end of a chapter. Leave your phone in another room or in your bag for that interval.',
          'If another task comes to mind, write a few words on paper and come back to the moment. The note gives you somewhere to put the thought until you need it.',
          '# Repeat when it helps',
          'Some days will lend themselves to a longer stretch. On busy days, choose something short. The habit should make an ordinary moment feel a little more like your own.'
        ]),
      entry('kyoto', 'A first-timer’s guide to Kyoto',
        'Unhurried mornings, neighborhood walks, and a flexible three-day plan.', 'kyoto', 'Travel', [
          'A first Kyoto visit can fill up quickly. Pick one area each morning and leave enough time to eat, linger, or step indoors when the weather changes.',
          '# Day one in Higashiyama',
          'Start early and walk through the old streets around Yasaka Pagoda. Keep entrances clear and check signs before taking photos on residential lanes.',
          '# Day two along the river',
          'Walk a short stretch of the Kamo River and choose a place for lunch nearby. Keep an indoor stop in mind if rain is forecast.',
          '# Day three in the west',
          'Leave most of the morning for Arashiyama. Save the address of your accommodation in Japanese, download a map, and confirm current transport and site hours before setting out.'
        ]),
      entry('alpine', 'Pack light for a day on the trail',
        'What to bring when the goal is a few good hours outside.', 'alpine', 'Outdoors', [
          'Start with the weather forecast, the length of the route, and the daylight available. Tell someone where you are going and when you expect to be back.',
          '# Put the essentials within reach',
          'Bring water, food, a warm layer, sun protection, a headlamp, a small first-aid kit, and a map you can use offline. Keep a rain shell close to the top of the bag.',
          '# Check the route at the trailhead',
          'Read posted closures and check whether stream crossings or exposed sections are likely to slow you down. Treat the turnaround time as part of the route.',
          'Back at the car or bus stop, jot down what you used and what you wished you had brought. Your next packing list can start there.'
        ], 100)
    ]
  }
}
