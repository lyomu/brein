/* The emoji the chat picker offers, grouped, each with the words it is found by. */
export interface EmojiGroup { id: string; label: string; icon: string; items: [emoji: string, words: string][] }

const g = (id: string, label: string, icon: string, list: string): EmojiGroup => ({
  id,
  label,
  icon,
  items: list.trim().split('\n').map((l) => {
    const [emoji, ...words] = l.trim().split(' ');
    return [emoji!, words.join(' ')];
  }),
});

export const EMOJI: EmojiGroup[] = [
  g('smileys', 'Smileys', 'sentiment_satisfied', `
😀 grinning smile happy
😃 smiley happy joy
😄 smile happy laugh
😁 grin beaming
😆 laughing satisfied
😅 sweat smile relief
🤣 rofl rolling laughing
😂 joy tears laughing
🙂 slightly smiling
🙃 upside down silly
😉 wink
😊 blush smiling
😇 innocent halo angel
🥰 smiling hearts love
😍 heart eyes love
🤩 star struck wow
😘 kiss blowing
😋 yum delicious
😛 tongue
😜 winking tongue crazy
🤪 zany crazy
🤑 money mouth rich
🤗 hug hugging
🤭 hand over mouth oops
🤫 shush quiet secret
🤔 thinking hmm
🤐 zipper mouth
🤨 raised eyebrow sceptical
😐 neutral meh
😑 expressionless
😶 no mouth speechless
😏 smirk
😒 unamused
🙄 eye roll
😬 grimace awkward
😮‍💨 exhale relief
🤥 lying
😌 relieved
😔 pensive sad
😪 sleepy
🤤 drooling
😴 sleeping zzz
😷 mask sick
🤒 thermometer sick ill
🤕 bandage hurt
🤢 nauseated sick
🤧 sneezing cold
🥵 hot sweating
🥶 cold freezing
🥴 woozy dizzy
😵 dizzy
🤯 mind blown exploding
🤠 cowboy
🥳 party celebrate
😎 sunglasses cool
🤓 nerd geek
🧐 monocle curious
😕 confused
😟 worried
🙁 frowning
😮 open mouth surprised
😯 hushed
😲 astonished shocked
😳 flushed embarrassed
🥺 pleading puppy eyes
😦 frowning open mouth
😧 anguished
😨 fearful scared
😰 anxious sweat
😥 sad relieved
😢 crying tear
😭 sob crying loud
😱 scream fear
😖 confounded
😣 persevering
😞 disappointed
😓 downcast sweat
😩 weary tired
😫 tired
🥱 yawn bored
😤 triumph huff
😡 pouting angry rage
😠 angry
🤬 cursing swearing
😈 smiling devil
💀 skull dead
💩 poop
🤡 clown
👻 ghost
👽 alien
🤖 robot bot
😺 cat smiling
🙈 see no evil monkey
🙉 hear no evil monkey
🙊 speak no evil monkey`),
  g('people', 'People', 'waving_hand', `
👋 wave hello hi bye
🤚 raised back hand
✋ raised hand high five
🖖 vulcan
👌 ok perfect
🤌 pinched fingers
🤏 pinching small
✌️ victory peace
🤞 crossed fingers luck
🤟 love you
🤘 rock on horns
🤙 call me shaka
👈 point left
👉 point right
👆 point up
👇 point down
☝️ index up
👍 thumbsup yes like +1
👎 thumbsdown no dislike -1
✊ fist raised
👊 punch fist bump
🤛 left fist
🤜 right fist
👏 clap applause
🙌 raised hands hooray celebrate
👐 open hands
🤲 palms up
🤝 handshake deal agreement
🙏 pray please thanks
✍️ writing
💅 nail polish
💪 muscle strong flex
🧠 brain smart
👀 eyes looking watching
👁️ eye
👅 tongue
👄 mouth
🧑‍💻 technologist coder developer
🧑‍💼 office worker
🧑‍🔧 mechanic
🧑‍🔬 scientist
🧑‍🎨 artist
🧑‍🏫 teacher
🧑‍⚕️ health worker doctor
🕵️ detective
💁 tipping hand info
🙋 raising hand question
🙇 bowing sorry
🤦 facepalm
🤷 shrug dunno
🏃 running
🚶 walking
🧘 yoga calm
👯 dancers
💃 dancing
🕺 man dancing
👪 family
🗣️ speaking
👥 people group`),
  g('nature', 'Nature', 'pets', `
🐶 dog puppy
🐱 cat kitten
🐭 mouse
🐰 rabbit bunny
🦊 fox
🐻 bear
🐼 panda
🐨 koala
🐯 tiger
🦁 lion
🐮 cow
🐷 pig
🐸 frog
🐵 monkey
🐔 chicken
🐧 penguin
🐦 bird
🦄 unicorn
🐝 bee
🐛 bug
🦋 butterfly
🐌 snail
🐢 turtle slow
🐍 snake
🐙 octopus
🐬 dolphin
🐳 whale
🦈 shark
🦖 dinosaur trex
🌵 cactus
🌲 tree evergreen
🌳 tree
🌴 palm tree
🌱 seedling growth
🍀 four leaf clover luck
🍁 maple leaf autumn
🌸 cherry blossom flower
🌹 rose
🌻 sunflower
🌷 tulip
💐 bouquet flowers
🌞 sun face
🌝 full moon face
🌙 moon crescent night
⭐ star
🌟 glowing star
✨ sparkles shiny new
⚡ lightning zap fast
🔥 fire lit hot
🌈 rainbow
☀️ sunny
⛅ partly cloudy
☁️ cloud
🌧️ rain
⛈️ storm thunder
❄️ snowflake cold
☃️ snowman
🌊 wave water ocean
💧 droplet water
🌍 earth globe world`),
  g('food', 'Food', 'restaurant', `
🍏 green apple
🍎 apple red
🍊 orange tangerine
🍋 lemon
🍌 banana
🍉 watermelon
🍇 grapes
🍓 strawberry
🫐 blueberries
🍒 cherries
🍑 peach
🥭 mango
🍍 pineapple
🥥 coconut
🥑 avocado
🍅 tomato
🌶️ hot pepper spicy
🌽 corn
🥕 carrot
🥔 potato
🥐 croissant
🍞 bread
🧀 cheese
🥚 egg
🍳 cooking breakfast
🥞 pancakes
🥓 bacon
🍔 hamburger burger
🍟 fries
🍕 pizza
🌭 hot dog
🥪 sandwich
🌮 taco
🌯 burrito
🥗 salad
🍝 spaghetti pasta
🍜 ramen noodles
🍣 sushi
🍱 bento
🍛 curry rice
🍚 rice
🍩 doughnut donut
🍪 cookie
🎂 birthday cake
🍰 cake shortcake
🧁 cupcake
🍫 chocolate
🍬 candy sweet
🍿 popcorn
☕ coffee tea hot
🍵 tea
🧃 juice box
🥤 soft drink soda
🍺 beer
🍻 cheers beers
🥂 champagne toast cheers
🍷 wine
🍸 cocktail
🍾 bottle popping celebrate`),
  g('activity', 'Activity', 'sports_soccer', `
⚽ soccer football
🏀 basketball
🏈 american football
⚾ baseball
🎾 tennis
🏐 volleyball
🏉 rugby
🎱 pool 8 ball
🏓 ping pong
🏸 badminton
🥅 goal net
⛳ golf
🏹 bow arrow
🎣 fishing
🥊 boxing
🎽 running shirt
🛹 skateboard
⛷️ skier
🏂 snowboard
🏋️ weight lifting gym
🚴 cycling bike
🏆 trophy winner
🥇 gold medal first
🥈 silver medal second
🥉 bronze medal third
🏅 medal
🎖️ military medal
🎗️ ribbon
🎫 ticket
🎪 circus
🎭 theatre
🎨 art palette
🎬 clapper movie
🎤 microphone sing
🎧 headphones music
🎼 score music
🎹 piano keyboard
🥁 drum
🎷 saxophone
🎺 trumpet
🎸 guitar
🎲 dice game
♟️ chess
🎯 target bullseye goal
🎳 bowling
🎮 video game controller
🧩 puzzle piece`),
  g('travel', 'Travel', 'flight', `
🚗 car
🚕 taxi
🚌 bus
🚎 trolleybus
🏎️ racing car fast
🚓 police car
🚑 ambulance
🚒 fire engine
🚚 truck delivery
🚜 tractor
🛵 scooter
🚲 bicycle
🚂 train locomotive
🚆 train
🚇 metro subway
✈️ airplane flight travel
🛫 departure
🛬 arrival
🚀 rocket launch ship
🛸 ufo
🚁 helicopter
⛵ sailboat
🚢 ship
⚓ anchor
🗺️ map
🧭 compass
🏔️ mountain snow
⛰️ mountain
🏕️ camping
🏖️ beach
🏝️ island
🏜️ desert
🏠 house home
🏡 house garden
🏢 office building
🏬 department store
🏭 factory
🏥 hospital
🏦 bank
🏨 hotel
🏫 school
🗽 statue liberty
🗼 tower
🌆 city dusk
🌃 night city
🌉 bridge night
🎡 ferris wheel
🎢 roller coaster`),
  g('objects', 'Objects', 'lightbulb', `
⌚ watch
📱 phone mobile
💻 laptop computer
⌨️ keyboard
🖥️ desktop computer
🖨️ printer
🖱️ mouse computer
💾 floppy save
💿 disc
📷 camera
📹 video camera
🎥 movie camera
📞 telephone call
☎️ phone
📺 television tv
📻 radio
⏰ alarm clock
⏳ hourglass waiting
⌛ hourglass done
📡 satellite
🔋 battery
🔌 plug
💡 bulb idea
🔦 flashlight
🕯️ candle
🧯 fire extinguisher
💸 money flying
💵 dollar cash
💰 money bag
💳 credit card
💎 gem diamond
⚖️ scales balance law
🧰 toolbox
🔧 wrench fix
🔨 hammer build
🛠️ tools
⚙️ gear settings
🧱 brick
🔩 nut bolt
🧲 magnet
🔫 water pistol
💣 bomb
🔪 knife
🛡️ shield security
🔮 crystal ball
🧿 nazar
💈 barber
🔭 telescope
🔬 microscope science
🩺 stethoscope
💊 pill
💉 syringe vaccine
🧬 dna
🧪 test tube experiment
🌡️ thermometer
🧹 broom clean
🧺 basket
🧻 roll paper
🚪 door
🪑 chair
🛏️ bed
🛋️ couch
🚿 shower
🛁 bathtub
🔑 key
🗝️ old key
🎁 gift present
🎈 balloon
🎉 tada party celebrate
🎊 confetti ball
🎀 ribbon bow
🪄 magic wand
✉️ envelope mail email
📧 email
📨 incoming envelope
📩 envelope arrow
📦 package box shipping
📫 mailbox
📝 memo note write
📄 page document
📃 page curl
📑 bookmark tabs
📊 bar chart stats
📈 chart increasing up growth
📉 chart decreasing down
🗒️ notepad
📅 calendar date
📆 tear off calendar
🗓️ spiral calendar
📇 card index
📋 clipboard
📌 pushpin pin
📍 round pushpin location
📎 paperclip attach
🖇️ paperclips
📏 ruler
📐 triangle ruler
✂️ scissors cut
🗃️ card file box
🗄️ file cabinet
🗑️ wastebasket trash
🔒 lock locked secure
🔓 unlock
🔏 lock pen
🔐 lock key
🖊️ pen
✏️ pencil
🖍️ crayon
📚 books library
📖 book open
🔖 bookmark
🏷️ label tag
📰 newspaper news
🔗 link chain
🧾 receipt
📣 megaphone announcement
📢 loudspeaker
🔔 bell notification
🔕 no bell mute`),
  g('symbols', 'Symbols', 'favorite', `
❤️ heart love red
🧡 orange heart
💛 yellow heart
💚 green heart
💙 blue heart
💜 purple heart
🖤 black heart
🤍 white heart
🤎 brown heart
💔 broken heart
❣️ heart exclamation
💕 two hearts
💞 revolving hearts
💓 beating heart
💗 growing heart
💖 sparkling heart
💘 heart arrow
💝 heart ribbon
💯 100 hundred perfect
💢 anger
💥 boom collision
💫 dizzy star
💦 sweat drops
💨 dash fast
💬 speech bubble chat comment
💭 thought bubble
🗯️ anger bubble
💤 zzz sleep
✅ white check mark done yes
☑️ ballot check
✔️ check mark
❌ x cross no wrong
❎ cross mark button
➕ plus add
➖ minus
➗ divide
✖️ multiply
❓ question
❔ white question
❗ exclamation important
❕ white exclamation
‼️ double exclamation
⁉️ interrobang
⚠️ warning caution
🚫 prohibited no
⛔ no entry stop
🛑 stop sign
⭕ circle
🔴 red circle
🟠 orange circle
🟡 yellow circle
🟢 green circle
🔵 blue circle
🟣 purple circle
⚫ black circle
⚪ white circle
🟥 red square
🟩 green square
🟦 blue square
🔺 red triangle up
🔻 red triangle down
🔸 orange diamond small
🔹 blue diamond small
▶️ play
⏸️ pause
⏹️ stop
⏺️ record
⏭️ next track
⏮️ previous track
🔁 repeat
🔄 arrows counterclockwise refresh sync
➡️ right arrow
⬅️ left arrow
⬆️ up arrow
⬇️ down arrow
↩️ return left
↪️ return right
🔀 shuffle
🆕 new
🆗 ok button
🆙 up button
🆒 cool button
🆓 free
🆘 sos help
ℹ️ information
🔝 top
🔜 soon
♻️ recycle
⚜️ fleur de lis
🔱 trident
✳️ eight spoked asterisk
❇️ sparkle
©️ copyright
®️ registered
™️ trademark
#️⃣ hash number
🔢 numbers
🔤 abc letters
🏁 chequered flag finish
🚩 red flag
🏳️ white flag
🏴 black flag
🏳️‍🌈 rainbow flag pride`),
];

export const ALL_EMOJI = EMOJI.flatMap((group) => group.items);
