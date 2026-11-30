/* menu.js — turns W&L dining menu lines into tagged foods.

   menu.json is written by tools/fetch_menu.py (run daily by a GitHub Action)
   because the university feed sends no CORS headers and a browser on
   github.io cannot read it directly.

   A line like "Crispy Chicken Caesar Wrap" has no sensory tags, so we either
   match it to a food already in foods.js or infer tags from how it's cooked and
   what's in it. Cooking method is checked before ingredient, because "roasted
   broccoli" and "steamed broccoli" are completely different foods to eat. */

/* Lines that are stations, instructions or drinks rather than a food to try. */
const MENU_SKIP = /topping bar|^chef's choice|fountain drink|^assorted|^condiments?$|^beverages?$/i;

/* Names in the menu that mean a food already tagged in foods.js. */
const MENU_ALIAS = {
  'white rice':'White rice', 'brown rice':'Brown rice', 'steamed rice':'White rice',
  'french fries':'French fries', 'house fries':'French fries',
  'crinkle cut fries':'French fries', 'sweet potato fries':'Sweet potato fries',
  'tater tots':'Tater tots', 'hash browns':'Hash browns',
  'mashed potatoes':'Mashed potatoes', 'baked potato':'Baked potato',
  'scrambled eggs':'Scrambled eggs', 'hard boiled eggs':'Hard-boiled egg',
  'bacon':'Bacon', 'sausage links':'Sausage links', 'turkey sausage links':'Sausage links',
  'pepperoni pizza':'Pepperoni pizza', 'cheese pizza':'Cheese pizza',
  'pancakes':'Pancakes', 'waffles':'Waffle', 'french toast':'French toast',
  'grilled chicken breast':'Grilled chicken', 'chicken tenders':'Chicken tenders',
  'chicken nuggets':'Chicken nuggets', 'steamed broccoli':'Steamed broccoli',
  'roasted broccoli':'Roasted broccoli', 'green beans':'Green beans',
  'tomato basil soup':'Tomato soup', 'tomato soup':'Tomato soup',
  'chicken noodle soup':'Chicken noodle soup', 'marinara':'Marinara',
  'alfredo sauce':'Alfredo sauce', 'sub roll':'Dinner roll', 'dinner roll':'Dinner roll',
  'pita bread':'Pita bread', 'corn':'Corn', 'black beans':'Black beans',
  'oatmeal':'Plain oatmeal', 'grits':'Grits', 'hamburger':'Hamburger patty',
  'cheeseburger':'Cheeseburger', 'hot dog':'Hot dog', 'edamame':'Edamame',
  'tofu':'Tofu', 'hummus':'Hummus', 'guacamole':'Guacamole', 'salsa':'Salsa'
};

/* Cooking method first — it decides texture more than the ingredient does. */
const METHOD_RULES = [
  [/crispy|crunchy|fried|crinkle|tempura|breaded|panko|katsu/, { t:['crispy','crunchy'], w:'dry' }],
  [/roasted|baked|grilled|charred|blackened/,                  { t:['firm','soft'],      w:'moist' }],
  [/steamed|boiled|poached/,                                   { t:['soft','firm'],      w:'moist' }],
  [/creamy|alfredo|cheesy|au gratin|scalloped/,                { t:['creamy','smooth'],  w:'saucy' }],
  [/mashed|pureed|whipped/,                                    { t:['smooth','creamy'],  w:'moist' }],
  [/sauteed|stir.?fry|chow mein|lo mein/,                      { t:['soft','slimy'],     w:'saucy' }],
  [/braised|stewed|simmered|smothered/,                        { t:['soft','stringy'],   w:'saucy' }]
];

/* Then the main ingredient / dish shape. Specific entries come first: without
   them "Potato Salad" matches /salad/ and reads as a cold crunchy leaf salad. */
const FOOD_RULES = [
  [/potato salad|egg salad|tuna salad|chicken salad|macaroni salad/,
                                            { t:['creamy','lumpy'], p:['cold'], f:['tangy','rich'], k:['beige'], w:'moist', m:'mixed' }],
  [/pita chips|tortilla chips|chips\b/,     { t:['crunchy','crispy'], p:['room'], f:['salty'], k:['beige'], w:'dry', m:'pieces' }],
  [/spring roll|egg roll/,                  { t:['crispy','chewy'], p:['hot'], f:['savory'], k:['beige'], w:'dry', m:'pieces' }],
  [/soup|bisque|broth|chowder|pho|ramen/,   { t:['smooth','soft'], p:['hot'],  f:['savory','salty'], w:'wet',   m:'liquid' }],
  [/pizza/,                                 { t:['chewy','crispy'], p:['hot'], f:['salty','rich','tangy'], k:['red'], w:'moist', m:'slice' }],
  [/pasta|noodle|mein|spaghetti|ziti|shells|ravioli|penne|linguine|fettucc?ine|lasagna|\bmac\b|macaroni|pierogi|dumpling/,
                                            { t:['soft','chewy'],  p:['hot'],  f:['bland','savory'], k:['beige'], w:'saucy', m:'mixed' }],
  [/\brice\b|pilaf|risotto|couscous|quinoa|granola|\boats?\b|oatmeal|grits/,{ t:['soft','grainy'], p:['hot'],  f:['bland'],   k:['white'],  w:'moist', m:'pieces' }],
  [/salad|slaw|insalata/,                   { t:['crunchy','juicy'], p:['cold'], f:['bland','tangy'], k:['green'], w:'wet', m:'mixed' }],
  [/wrap|burrito|quesadilla|taco|sandwich|sub|panini|burger|hoagie|philly/,
                                            { t:['soft','chewy'],  p:['warm'], f:['savory','salty'], k:['beige'], w:'moist', m:'mixed' }],
  [/\begg|omelet|frittata|scrambl/,         { t:['soft','fluffy'], p:['hot'],  f:['bland','salty'], k:['yellow'], w:'moist', m:'mixed' }],
  [/pancake|waffle|french toast|crepe/,     { t:['fluffy','soft'], p:['hot'],  f:['sweet'],   k:['beige'],  w:'moist', m:'slice' }],
  [/bread|\broll|\bbun\b|biscuit|toast|bagel|muffin|naan|pita|tortilla|croissant|ciabatta|knot|baguette|focaccia/,
                                            { t:['soft','chewy'],  p:['warm'], f:['bland'],   k:['beige'],  w:'dry',   m:'slice' }],
  [/fries|tots|wedges|chips|hash brown/,               { t:['crispy','soft'], p:['hot'],  f:['salty'],   k:['yellow'], w:'dry',   m:'strips' }],
  [/potato|yam/,                            { t:['soft','creamy'], p:['hot'],  f:['bland'],   k:['beige'],  w:'moist', m:'pieces' }],
  [/sauce|gravy|dressing|aioli|vinaigrette|glaze|dip|pesto|marinara/,
                                            { t:['smooth'],        p:['warm'], f:['savory','tangy'], w:'saucy', m:'spread' }],
  [/chicken|turkey|pork|beef|steak|brisket|lamb|meatball|sausage|bacon|\bham\b|gyro|\brib\b|prime rib|chili|\bblt\b|meatloaf/,
                                            { t:['firm','chewy'],  p:['hot'],  f:['savory','salty'], k:['brown'], w:'moist', m:'pieces' }],
  [/shrimp|salmon|fish|tilapia|cod|tuna|crab|scampi/,
                                            { t:['soft','flaky'],  p:['hot'],  f:['savory','rich'], k:['pink'],  w:'moist', m:'pieces' }],
  [/tofu|tempeh|seitan|chickpea|lentil|bean|\bdal\b|pigeon pea|aloo|matar/,{ t:['firm','soft'],  p:['hot'],  f:['bland','earthy'], k:['dark'], w:'moist', m:'pieces' }],
  [/broccoli|asparagus|brussels|green bean|spinach|kale|zucchini|cabbage|\bpeas?\b|bok choy|collard|greens|chard|okra|ratatouille|calabacitas/,
                                            { t:['firm','soft'],   p:['hot'],  f:['bitter','bland'], k:['green'], w:'moist', m:'pieces' }],
  [/carrot|squash|sweet potato|pumpkin/,    { t:['soft','firm'],   p:['hot'],  f:['sweet'],   k:['orange'], w:'moist', m:'pieces' }],
  [/corn|cauliflower|mushroom|portabella|portobello|onion|pepper|tomato|vegetable|veggie|celeriac|beet|plantain|maque choux|caponata/,
                                            { t:['firm','soft'],   p:['hot'],  f:['bland'],   k:['yellow'], w:'moist', m:'pieces' }],
  [/cheese|mozzarella|cheddar|feta|parmesan|paneer|queso|\bbutter\b/,{ t:['smooth','firm'], p:['warm'], f:['salty','rich'], k:['yellow'], w:'moist', m:'pieces' }],
  [/yogurt|parfait|pudding|smoothie/,       { t:['creamy','smooth'], p:['cold'], f:['sweet','tangy'], k:['white'], w:'wet', m:'mixed' }],
  [/fruit|berr(y|ies)|melon|apple|banana|orange|grape|pineapple|mango/,
                                            { t:['juicy','soft'],  p:['cold'], f:['sweet'],   k:['red'],    w:'wet',   m:'pieces' }],
  [/cookie|brownie|\bcake\b|\bpie\b|donut|pastry|dessert|cobbler/,
                                            { t:['soft','chewy'],  p:['room'], f:['sweet','rich'], k:['brown'], w:'moist', m:'slice' }]
];

/* Flavour and colour words that override whatever the rules guessed. */
const FLAVOUR_RULES = [
  [/spicy|jerk|buffalo|sriracha|chipotle|cajun|jalapeno|curry|tikka|tso/, 'spicy'],
  [/honey|maple|sweet|brown sugar|cinnamon|glazed|teriyaki/,              'sweet'],
  [/garlic|savory|herb|rosemary|umami|soy/,                               'savory'],
  [/lemon|lime|citrus|vinegar|pickled|tangy|balsamic/,                    'tangy'],
  [/cheesy|creamy|butter|alfredo|rich/,                                   'rich'],
  [/salted|salty|bacon|parmesan/,                                         'salty']
];
const COLOUR_RULES = [
  [/broccoli|spinach|green|kale|pesto|brussels|asparagus|edamame|guacamole/, 'green'],
  [/tomato|marinara|red|strawberry|marinated|buffalo/,                      'red'],
  [/sweet potato|carrot|squash|pumpkin|orange|cheddar/,                     'orange'],
  [/white|alfredo|rice|cream|mozzarella|vanilla/,                           'white'],
  [/chocolate|brown|beef|gravy|mushroom|bbq/,                               'brown']
];

const norm = s => s.toLowerCase()
  .replace(/\bw\/\s*/g, ' ')       // "w/" -> nothing
  .replace(/\s+bar$/, ' ')         // "Macaroni & Cheese Bar" is still a food
  .replace(/[^a-z0-9' ]+/g, ' ')   // keeps parenthetical words: for several
  .replace(/\s+/g, ' ').trim();   // dishes they are the only English there

/* Turn one menu line into something similarity() can score. */
function inferFood(line, venue, section){
  const n = norm(line);
  if(!n || MENU_SKIP.test(line)) return null;

  // Already a tagged food? Use the real thing.
  const aliased = MENU_ALIAS[n];
  if(aliased){
    const f = SEED_FOODS.find(x => x.n === aliased);
    if(f) return { ...f, n: line, libraryName: aliased, venue, section, fromMenu:true };
  }
  const exact = SEED_FOODS.find(x => norm(x.n) === n);
  if(exact) return { ...exact, n: line, libraryName: exact.n, venue, section, fromMenu:true };

  // Otherwise infer. Start empty, layer method over dish over flavour.
  let tags = null;
  for(const [re, t] of FOOD_RULES) if(re.test(n)){ tags = { ...t }; break; }
  if(!tags){
    // No idea what it is, but "Roasted X" still tells us how it eats.
    const m = METHOD_RULES.find(([re]) => re.test(n));
    if(!m) return null;                        // genuinely unrecognisable
    tags = { t:[...m[1].t], p:['hot'], f:['savory'], k:['beige'],
             w:m[1].w || 'moist', m:'pieces', vague:true };
  }

  tags.t = [...tags.t]; tags.f = [...(tags.f||['bland'])];
  tags.k = [...(tags.k||['beige'])]; tags.p = [...(tags.p||['warm'])];

  for(const [re, m] of METHOD_RULES) if(re.test(n)){
    tags.t = [...new Set([...m.t, ...tags.t])].slice(0,3);
    if(m.w) tags.w = m.w;
    break;
  }
  for(const [re, f] of FLAVOUR_RULES) if(re.test(n)){ tags.f = [...new Set([f, ...tags.f])].slice(0,3); break; }
  for(const [re, k] of COLOUR_RULES)  if(re.test(n)){ tags.k = [k]; break; }

  // Anything joined by "with"/"&"/"," is a combination food.
  if(/\bw\/|\bwith\b|&|,/.test(line.toLowerCase())) tags.m = 'mixed';

  return { n: line, c:'menu', ...tags, venue, section, fromMenu:true, inferred:true };
}

/* ---- loading menu.json, with an offline copy ---- */
const MENU_KEY = 'plate.menu.v1';
let MENU = null;

async function loadMenu(){
  try{
    const cached = localStorage.getItem(MENU_KEY);
    if(cached) MENU = JSON.parse(cached);
  }catch(e){ /* corrupt cache is not worth crashing over */ }

  try{
    const r = await fetch('menu.json', { cache:'no-cache' });
    if(r.ok){
      const fresh = await r.json();
      if(fresh && fresh.venues){
        MENU = fresh;
        try{ localStorage.setItem(MENU_KEY, JSON.stringify(fresh)); }catch(e){}
      }
    }
  }catch(e){ /* offline — the cached copy above still stands */ }
  return MENU;
}

const DAY_NAMES = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

/* Which Marketplace meal is being served right now. */
function currentMeal(d = new Date()){
  const h = d.getHours() + d.getMinutes()/60;
  if(h < 10.5) return 'Breakfast';
  if(h < 16.5) return 'Lunch';
  return 'Dinner';
}

/* Every food on today's menu, tagged, deduped, newest venue info attached. */
function todaysMenuFoods(day = DAY_NAMES[new Date().getDay()]){
  if(!MENU || !MENU.venues) return [];
  const out = [], seen = new Set();
  for(const [venue, days] of Object.entries(MENU.venues)){
    if(venue === 'Sorority Dining') continue;         // not open to her
    const sections = days[day];
    if(!sections) continue;
    for(const s of sections){
      for(const line of s.items){
        const f = inferFood(line, venue, s.section);
        if(!f) continue;
        const key = norm(line) + '|' + venue;
        if(seen.has(key)) continue;
        seen.add(key);
        out.push(f);
      }
    }
  }
  return out;
}

/* Rank what's being served today by how small a step it is for her. */
function menuSuggestions(limit = 5, day){
  const safe = S.profile.safe.map(byName).filter(Boolean);
  if(!safe.length) return [];
  const p = S.profile;
  const meal = currentMeal();
  const out = [];

  for(const f of todaysMenuFoods(day)){
    const lib = f.libraryName || f.n;
    if(isSafe(lib) || isParked(lib)) continue;
    if(p.noMixed && f.m === 'mixed') continue;
    if(p.noSaucy && f.w === 'saucy') continue;

    let best = null;
    for(const s of safe){
      const r = similarity(s, f);
      if(!best || r.score > best.score) best = { ...r, from:s.n };
    }
    if(!best || best.score <= 0.34) continue;

    // Prefer the meal that's actually being served now.
    const relevant = f.venue === 'Cafe 77' ||
                     f.venue === 'Marketplace ' + meal;
    // A sauce on its own is not a thing to go try — "Dumpling Sauce" kept
    // surfacing as a top pick. Still listed in the full menu, just not pushed.
    const condiment = f.m === 'spread' || /sauce|dressing|gravy|syrup|dip$/i.test(f.n);
    out.push({ food:f, ...best, relevant,
               sort: best.score + (relevant ? 0.15 : 0) - (condiment ? 0.3 : 0) });
  }

  out.sort((a,b) => b.sort - a.sort);

  // Don't stack five things from one station.
  const perStation = {}, picked = [];
  for(const o of out){
    const k = o.food.venue + '|' + o.food.section;
    perStation[k] = (perStation[k] || 0) + 1;
    if(perStation[k] <= 2) picked.push(o);
  }
  return picked.slice(0, limit);
}
