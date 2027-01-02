const {
  Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder: Slash, MessageFlags, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits, EmbedBuilder,
} = require('discord.js');
const { MongoClient } = require('mongodb');
const { AttachmentBuilder } = require('discord.js');
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
GlobalFonts.registerFromPath(require.resolve('@fontsource/poppins/files/poppins-latin-700-normal.woff2'), 'Poppins');
const C = require('./config');
const PLAYERS = require('./players.json');
const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID, MONGODB_URI, PORT } = process.env;

const GREEN = 0x22c55e, YELLOW = 0xfacc15, RED = 0xef4444;
// team colour aur emoji (config.js ke team naam se match)
const STYLE = {
  'Lahore Qalandars': [0x22c55e, '🟢'], 'Karachi Kings': [0x2563eb, '🔵'],
  'Islamabad United': [0xef4444, '🔴'], 'Peshawar Zalmi': [0xfacc15, '🟡'],
  'Quetta Gladiators': [0x8b5cf6, '🟣'], 'Multan Sultans': [0x15803d, '🌿'],
  'Hyderabad': [0xf97316, '🟠'], 'Rawalpindi': [0x14b8a6, '💠'],
};
const style = (t) => STYLE[t] ?? [GREEN, '🏏'];
let client = null;
const money = (l) => `${(l / 100).toFixed(2)} Cr`;
const card = (title, text, color = GREEN) =>
  new EmbedBuilder().setTitle(title).setDescription(text).setColor(color)
    .setAuthor({ name: C.name, iconURL: client?.user?.displayAvatarURL() }).setTimestamp();
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const players = () => [...PLAYERS, ...(data.players ?? [])];
const CAT = { 'Category 1': [420, '💎'], 'Category 2': [210, '🔷'], 'Category 3': [110, '🥇'], 'Category 4': [60, '🥈'] };
const COMEBACK = { 420: 210, 210: 110, 110: 60, 60: 30 };
const ROLES = ['batter', 'wicketkeeper', 'spin all-rounder', 'fast all-rounder', 'spin bowler', 'fast bowler'];
const roleRank = (p) => { const k = ROLES.indexOf(p.role.toLowerCase()); return k < 0 ? ROLES.length : k; };
const groupRank = (p) => (p.capped === false ? 2 : 0) + (p.overseas ? 1 : 0);
const uncappedLocal = (p) => !p.overseas && p.capped === false;
const byBase = (b) => (b >= 420 ? 'Category 1' : b >= 210 ? 'Category 2' : b >= 110 ? 'Category 3' : 'Category 4');
const info = (name) => {
  const p = players().find((x) => same(x.name, name)) ?? { name, role: 'Player' };
  const key = name.toLowerCase();
  const set = data.categories?.[key] ?? p.category;
  const category = uncappedLocal(p) ? 'Category 4' : CAT[set] ? set : (p.base ? byBase(p.base) : null);
  let base = category ? CAT[category][0] : p.base;
  if (base && data.half?.includes(p.name)) base = COMEBACK[base] ?? Math.round(base / 2);
  return { ...p, category, base, image: data.images?.[key] ?? p.image };
};
const label = (a) => { const c = info(a.player).category ?? byBase(a.base); return `${CAT[c][1]} ${c}`; };
const pos = (n) => { const k = data.order?.indexOf(n) ?? -1; return k < 0 ? 1e6 : k; };
const locked = (n) => !!data.locked?.some((x) => same(x, n));
const queueList = () => players()
  .filter((x) => !find(x.name) && !locked(x.name) && !data.unsold.includes(x.name) && (!data.comeback || data.half.includes(x.name)))
  .map((x) => info(x.name))
  .sort((a, b) => pos(a.name) - pos(b.name) || (data.comeback ? 0 : b.base - a.base || roleRank(a) - roleRank(b) || groupRank(a) - groupRank(b)));

const fresh = () => ({
  teams: Object.fromEntries(C.teams.map((t) => [t, { owner: null, purse: C.purse, squad: [] }])),
  unsold: [], history: [],
});
let data = fresh();
let store = null;
let queue = Promise.resolve();
const save = () => {
  scheduleBoards();
  if (!store) return;
  let active = null;
  if (auction) {
    const { timeout, warn, message, ...rest } = auction;
    active = { ...rest, channelId: message?.channelId, messageId: message?.id };
  }
  const snapshot = structuredClone({ ...data, active, autoChannel: auto?.channel?.id ?? null, autoCategory: auto?.category ?? null });
  queue = queue.then(() => store.replaceOne({ _id: GUILD_ID }, snapshot, { upsert: true }))
    .catch((e) => console.error('MongoDB save fail:', e));
};
// #teams aur #squad ke messages khud update hote hain
let boardTimer = null;
const shown = {};
function scheduleBoards() {
  if (!client || !data.boards) return;
  clearTimeout(boardTimer);
  boardTimer = setTimeout(() => refreshBoards().catch(console.error), 2000);
}
const squadCard = (n) => {
  const t = data.teams[n];
  const list = t.squad.map((p, k) => `\`${k + 1}.\` ${p.name}${p.overseas ? ' ✈️' : ''} — **${money(p.price)}**`);
  const e = card(`${style(n)[1]} ${n}`, `👤 ${t.owner ? `<@${t.owner}>` : 'Owner nahi'}\n💰 **${money(t.purse)}** • 👥 ${t.squad.length}/${C.maxSquad}\n\n${list.join('\n') || '*Squad khali hai*'}`, style(n)[0]);
  if (data.logos?.[n]) e.setThumbnail(data.logos[n]);
  return e;
};
async function refreshBoards() {
  const edit = async (ref, key, embed) => {
    const { timestamp, ...body } = embed.data;
    const json = JSON.stringify(body);
    if (!ref || shown[key] === json) return;
    const channel = await client.channels.fetch(ref.channel);
    await channel.messages.edit(ref.message, { embeds: [embed] });
    shown[key] = json;
  };
  await edit(data.boards.teams, 'teams', board()).catch(console.error);
  for (const n of C.teams) await edit(data.boards.squad?.[n], n, squadCard(n)).catch(console.error);
}

const log = (text) => {
  data.history.push(`<t:${Math.floor(Date.now() / 1000)}:t> ${text}`);
  data.history = data.history.slice(-100);
  save();
  client?.guilds.cache.get(GUILD_ID)?.channels.cache.find((c) => c.name === 'history')
    ?.send({ embeds: [card('📜 History', text)] }).catch(console.error);
};

const find = (player) => Object.entries(data.teams)
  .find(([, t]) => t.squad.some((p) => same(p.name, player)));
// null = kharid sakta hai, warna wajah
const blocked = (team, player, price) => {
  if (price > team.purse) return `Budget kam hai: ${money(team.purse)} bacha hai.`;
  if (team.squad.length >= C.maxSquad) return 'Squad full hai.';
  if (info(player).overseas && team.squad.filter((p) => p.overseas).length >= C.maxOverseas) return 'Overseas limit poori hai.';
  return null;
};
const add = (team, player, price) => {
  if (price > team.purse) return false;
  const { overseas = false, u23 = false } = info(player);
  team.purse -= price;
  team.squad.push({ name: player, price, overseas, u23 });
  data.unsold = data.unsold.filter((n) => !same(n, player));
  return true;
};

let auction = null;
let auto = null; // { channel, timer } jab auto mode on ho
const GAP = 8; // auto mode mein do players ke beech seconds
const nextPlayer = (set = auto?.category) => queueList().find((p) => !set || p.category === set);
const create = (id, player, base) => ({ id, player, base, bid: base, team: null, paused: false, feed: [], mode: 'open', bids: {} });
const stopAuto = () => { clearTimeout(auto?.timer); auto = null; save(); };

async function autoNext() {
  if (!auto || auction) return;
  const p = nextPlayer();
  if (!p) {
    const { channel } = auto;
    stopAuto();
    return channel.send({ embeds: [card('🏁 Set Complete', 'Is set ke players khatam. Agla set: `/next category:` chuno. Unsold ke liye `/unsoldround`.'), board()] });
  }
  auction = create(String(Date.now()), p.name, p.base);
  run();
  const a = auction;
  a.message = await auto.channel.send(view());
  save();
}
const minBid = () => (auction.team ? auction.bid + C.increment(auction.bid) : auction.base);

const jumpBid = () => minBid() + 2 * C.increment(minBid());

const button = (id, label, look) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(look);
const baseView = () => {
  const a = auction, p = info(a.player);
  if (a.mode !== 'open') {
    const dutch = a.mode === 'dutch';
    const embed = card(`${dutch ? '📉 DUTCH' : '🤫 BLIND'} • ${a.player.toUpperCase()}`, dutch
      ? `## 💰 ${money(a.bid)}\nPrice har 10s girti hai (min ${money(a.floor)}). Pehle **Buy** dabane wale ka player.`
      : `Base **${money(a.base)}**\nSecret bid lagao. ${a.paused ? '⏸️ Paused' : `Result <t:${a.ends}:R>`}\nBids aayi: **${Object.keys(a.bids).length}**`, a.paused ? YELLOW : GREEN);
    if (p.image) embed.setImage(p.image);
    const b = button(`bid:${a.id}`, dutch ? `Buy ${money(a.bid)}` : 'Secret Bid', ButtonStyle.Success).setDisabled(a.paused);
    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(b)] };
  }
  const tags = [p.role, p.overseas ? '✈️ Overseas' : '🇵🇰 Local', p.u23 && '🌱 U23'].filter(Boolean);
  const color = a.paused ? YELLOW : a.team ? style(a.team)[0] : GREEN;
  const embed = card(`🏏  ${a.player.toUpperCase()}`, [
    `**${label(a)} Set**`,
    tags.map((t) => `\`${t}\``).join('  '),
    a.team ? `## 💰 ${money(a.bid)}\n👑 ${style(a.team)[1]} **${a.team}**` : `## 💰 ${money(a.base)}\n*Pehli bid ka intezar...*`,
  ].join('\n'), color).addFields(
    { name: 'Base Price', value: money(a.base), inline: true },
    { name: 'Next Bid', value: money(minBid()), inline: true },
    { name: 'Timer', value: a.paused ? '⏸️ Paused' : `⏳ <t:${a.ends}:R>`, inline: true },
  );
  if (a.feed.length) embed.addFields({ name: '📡 Live Bids', value: a.feed.join('\n') });
  if (p.image) embed.setImage(p.image);
  const btn = (id, label, emoji, look) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(look);
  const row = new ActionRowBuilder().addComponents(
    btn(`bid:${a.id}`, `Bid ${money(minBid())}`, '🔨', ButtonStyle.Success).setDisabled(a.paused),
    btn(`jump:${a.id}`, `Jump ${money(jumpBid())}`, '🚀', ButtonStyle.Danger).setDisabled(a.paused),
    btn('mine', 'My Squad', '📋', ButtonStyle.Primary),
    btn('board', 'Status', '🏆', ButtonStyle.Secondary),
    btn('info', 'Details', 'ℹ️', ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
};

// apna banaya hua player banner (jab photo link na ho)
function banner(a, stamp) {
  const p = info(a.player);
  const num = a.team ? style(a.team)[0] : 0xd4af37;
  const hex = '#' + num.toString(16).padStart(6, '0');
  const W = 1200, H = 520, c = createCanvas(W, H), x = c.getContext('2d');
  const box = (px, py, w, h, r, fill) => { x.beginPath(); x.roundRect(px, py, w, h, r); x.fillStyle = fill; x.fill(); };
  const text = (t, px, py, size, color, max = 700, align = 'left') => {
    x.font = `${size}px Poppins`; x.fillStyle = color; x.textAlign = align; x.fillText(t, px, py, max);
  };
  const bg = x.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#060a17'); bg.addColorStop(1, '#172044');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  // team colour ki tirchi pattiyan
  for (const [start, width, alpha] of [[0, 300, '55'], [330, 60, '33'], [420, 20, '22']]) {
    x.fillStyle = hex + alpha; x.beginPath();
    x.moveTo(start, 0); x.lineTo(start + width, 0); x.lineTo(start + width - 180, H); x.lineTo(start - 180, H); x.fill();
  }
  const glow = x.createRadialGradient(220, 220, 20, 220, 220, 190);
  glow.addColorStop(0, hex); glow.addColorStop(1, '#0b1020');
  x.beginPath(); x.arc(220, 220, 150, 0, Math.PI * 2); x.fillStyle = glow; x.fill();
  x.lineWidth = 10; x.strokeStyle = '#ffffff'; x.stroke();
  text(a.player.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase(), 220, 258, 110, '#ffffff', 250, 'center');
  text(C.name, 450, 58, 24, '#8f9bc4');
  box(450, 80, 290, 46, 23, hex);
  text(`${label(a).split(' ').slice(1).join(' ').toUpperCase()} SET`, 595, 112, 24, '#060a17', 260, 'center');
  text(a.player.toUpperCase(), 450, 200, 66, '#ffffff', 710);
  text(`${p.role.toUpperCase()}   •   ${p.overseas ? 'OVERSEAS' : 'LOCAL'}`, 450, 245, 28, '#aab4d4');
  box(450, 275, 710, 125, 18, '#ffffff14');
  text('BASE PRICE', 480, 315, 22, '#aab4d4');
  text(money(a.base), 480, 370, 40, '#ffffff', 220);
  text(stamp ? 'FINAL PRICE' : a.team ? 'CURRENT BID' : 'OPENING BID', 760, 315, 22, '#aab4d4');
  text(money(a.bid), 760, 378, 60, hex, 370);
  box(0, 430, W, 90, 0, a.team ? hex : '#0d1430');
  text(a.team ? `${stamp ? 'TEAM' : 'HIGHEST BIDDER'}:  ${a.team.toUpperCase()}` : 'WAITING FOR THE FIRST BID',
    W / 2, 488, 36, a.team ? '#060a17' : '#8f9bc4', 1100, 'center');
  if (stamp) {
    x.save(); x.translate(1040, 100); x.rotate(0.18);
    x.lineWidth = 7; x.strokeStyle = '#ffd54a'; x.strokeRect(-130, -50, 260, 100);
    text(stamp, 0, 22, 62, '#ffd54a', 230, 'center');
    x.restore();
  }
  return c.toBuffer('image/png');
}
const poster = (a, stamp) => new AttachmentBuilder(banner(a, stamp), { name: 'sold.png' });

const logo = (t) => data.logos?.[t];
const noLogo = () => (data.testMode ? [] : C.teams.filter((t) => !logo(t)));

const view = () => {
  const m = baseView();
  const a = auction;
  if (a.team && logo(a.team)) m.embeds[0].setThumbnail(logo(a.team));
  if (!info(a.player).image) {
    // blind auction mein koi bid ya team banner par nahi aati
    m.embeds[0].setImage('attachment://card.png');
    m.files = [new AttachmentBuilder(banner(a), { name: 'card.png' })];
    m.attachments = [];
  }
  m.components.push(new ActionRowBuilder().addComponents(
    ...(a.mode === 'open' ? [button(`cbid:${a.id}`, '✏️ Custom Bid', ButtonStyle.Primary).setDisabled(a.paused),button(`skip:${a.id}`, `⏭️ Skip (${a.passed?.length ?? 0})`, ButtonStyle.Secondary).setDisabled(a.paused)] : []),
    button('adm:pause', a.paused ? '▶️ Resume' : '⏸️ Pause', ButtonStyle.Secondary),
    button('adm:skip', '⏩ Skip Player (Admin)', ButtonStyle.Secondary),
    button('adm:hammer', '🔨 Hammer (Admin)', ButtonStyle.Secondary),
  ));
  return m;
};

function place(name, amount) {
  auction.bid = amount;
  auction.team = name;
  auction.passed = []; // nayi bid par sab dobara soch sakte hain
  auction.feed = [`${style(name)[1]} ${name} — **${money(amount)}**`, ...auction.feed].slice(0, 4);
  run();
}

const isAdmin = (i) => (C.admins?.length ? C.admins.includes(i.user.id) : i.memberPermissions.has(PermissionFlagsBits.Administrator));
function audit(i, what) {
  data.audit = [...(data.audit ?? []), `<t:${Math.floor(Date.now() / 1000)}:f> <@${i.user.id}> ${what}`].slice(-200);
  save();
}
const stop = (a) => { clearTimeout(a.timeout); clearTimeout(a.warn); };

function run(seconds = C.timer) {
  const a = auction;
  stop(a);
  save();
  if (a.mode === 'dutch') {
    a.timeout = setTimeout(() => {
      if (a.bid <= a.floor) return finish().catch(console.error);
      a.bid = Math.max(a.floor, a.bid - a.step);
      run();
      a.message?.edit(view()).catch(console.error);
    }, 10000);
    return;
  }
  if (seconds > 10) {
    a.warn = setTimeout(() => a.message?.channel.send(
      `⚠️ **Going once, going twice...** ${a.player}: 10 second baqi!`).catch(console.error), (seconds - 10) * 1000);
  }
  auction.ends = Math.floor(Date.now() / 1000) + seconds;
  auction.timeout = setTimeout(() => finish().catch(console.error), seconds * 1000);
}

async function finish() {
  const a = auction;
  stop(a);
  auction = null;
  if (a.mode === 'blind') {
    const best = Object.entries(a.bids).filter(([n, v]) => !blocked(data.teams[n], a.player, v))
      .sort((x, y) => y[1] - x[1])[0];
    if (best) [a.team, a.bid] = best;
  }
  let result;
  const files = [];
  if (a.team && add(data.teams[a.team], a.player, a.bid)) {
    result = card('🔨  SOLD!', `## ${a.player}\n${style(a.team)[1]} **${a.team}**`, style(a.team)[0]).addFields(
      { name: 'Final Price', value: `**${money(a.bid)}**`, inline: true },
      { name: 'Purse Left', value: money(data.teams[a.team].purse), inline: true },
      { name: 'Squad', value: `${data.teams[a.team].squad.length}/${C.maxSquad}`, inline: true },
    );
    result.setFooter({ text: `Transaction ID: PPA-${a.id.slice(-8)}` });
    if (logo(a.team)) result.setThumbnail(logo(a.team));
    if (info(a.player).image) result.setImage(info(a.player).image);
    else { result.setImage('attachment://sold.png'); files.push(poster(a, 'SOLD')); }
    log(`SOLD: ${a.player} → ${a.team}, ${money(a.bid)}`);
  } else {
    if (data.comeback && data.half.includes(a.player)) (data.locked ??= []).push(a.player);
    else if (!data.unsold.includes(a.player)) data.unsold.push(a.player);
    result = card('❌ Unsold', `**${a.player}** par koi bid nahi aayi.`, RED);
    log(`UNSOLD: ${a.player}`);
  }
  try {
    await a.message?.edit({ components: [] });
    await a.message?.channel.send({ embeds: [result], files });
  } catch (e) { console.error('Result bhejne mein masla:', e); }
  if (auto) auto.timer = setTimeout(() => autoNext().catch(console.error), GAP * 1000);
}

async function launch(i, extra = {}) {
  Object.assign(auction, extra);
  run(auction.mode === 'blind' ? 60 : C.timer);
  await i.deferReply();
  const message = await i.editReply(view());
  if (auction?.id === i.id) {
    auction.message = message;
    save();
  }
}

async function open(i, player, base) {
  auction = create(i.id, player, base);
  await launch(i);
}

const str = (name) => (o) => o.setName(name).setDescription(name).setRequired(true);
const crore = (o) => o.setName('crore').setDescription('Price (Cr)').setRequired(true).setMinValue(0.1);
const team = (o) => str('team')(o).addChoices(...C.teams.map((t) => ({ name: t, value: t })));
const cmd = (name, description) => new Slash().setName(name).setDescription(description);
const ADMIN = ['end', 'move', 'audit', 'testmode', 'reset', 'setbudget', 'removeowner', 'setlogo', 'setcategory', 'setimage', 'dutch', 'blind', 'start', 'stop', 'unsoldround', 'addplayer', 'setup', 'setowner', 'next', 'auction', 'pause', 'resume', 'cancel', 'sign', 'release'];
const commands = [
  cmd('addplayer', 'Naya player list mein daalo').addStringOption(str('player')).addStringOption(str('role'))
    .addNumberOption(crore)
    .addBooleanOption((o) => o.setName('overseas').setDescription('Overseas?'))
    .addBooleanOption((o) => o.setName('u23').setDescription('Under 23?'))
    .addStringOption((o) => o.setName('image').setDescription('Photo ka https link')),
  cmd('start', 'Auto auction shuru (players khud aayenge)'),
  cmd('stop', 'Auto auction band (chalta player poora hoga)'),
  cmd('unsoldround', 'Unsold players dobara list mein'),
  cmd('dutch', 'Reverse price auction').addStringOption(str('player')).addNumberOption(crore)
    .addNumberOption((o) => o.setName('min').setDescription('Sab se kam price (Cr)').setRequired(true).setMinValue(0.1)),
  cmd('blind', 'Secret bid auction').addStringOption(str('player')).addNumberOption(crore),
  cmd('top', 'Sab se mehnge players'),
  cmd('setimage', 'Player ki photo lagao').addStringOption(str('player')).addStringOption(str('link')),
  cmd('testmode', 'Testing ke liye logo check band').addBooleanOption((o) => o.setName('on').setDescription('True = testing').setRequired(true)),
  cmd('queue', 'Aane wale players'),
  cmd('move', 'Player ko queue mein upar neeche karo').addStringOption(str('player'))
    .addIntegerOption((o) => o.setName('position').setDescription('Nayi jagah').setRequired(true).setMinValue(1)),
  cmd('audit', 'Admin activity log'),
  cmd('end', 'Auction hamesha ke liye khatam').addBooleanOption((o) => o.setName('confirm').setDescription('True = pakka').setRequired(true)),
  cmd('setup', 'Channels aur rules banao'),
  cmd('setowner', 'Team owner set karo').addStringOption(team).addUserOption(str('user')),
  cmd('next', 'Agla player (category chuno to sirf wahi set)')
    .addStringOption((o) => o.setName('category').setDescription('Set')
      .addChoices(...['All', ...Object.keys(CAT)].map((k) => ({ name: k, value: k })))),
  cmd('auction', 'List se koi bhi player lagao')
    .addStringOption((o) => str('player')(o).setAutocomplete(true))
    .addNumberOption((o) => crore(o).setRequired(false)),
  cmd('reset', 'Naya auction: squads aur budget reset').addBooleanOption((o) => o.setName('confirm').setDescription('True = pakka').setRequired(true)),
  cmd('setbudget', 'Team ka bacha budget set karo').addStringOption(team).addNumberOption(crore),
  cmd('removeowner', 'Team ka owner hatao').addStringOption(team),
  cmd('setlogo', 'Team ka logo lagao').addStringOption(team).addStringOption(str('link')),
  cmd('setcategory', 'Player ki category badlo').addStringOption((o) => str('player')(o).setAutocomplete(true))
    .addStringOption((o) => str('category')(o).addChoices(...Object.keys(CAT).map((k) => ({ name: k, value: k })))),
  cmd('pause', 'Auction roko').addNumberOption((o) => o.setName('hours').setDescription('Itni der baad khud chale').setMinValue(0.01).setMaxValue(72)), cmd('resume', 'Auction chalao'), cmd('cancel', 'Auction cancel'),
  cmd('sign', 'Direct signing').addStringOption(team).addStringOption(str('player')).addNumberOption(crore),
  cmd('release', 'Player release karo (paisa wapas)').addStringOption(str('player')),
  cmd('status', 'Sab teams ka status'),
  cmd('squad', 'Team ka squad').addStringOption(team),
  cmd('history', 'Aakhri sales'), cmd('help', 'Commands'),
].map((c) => c.toJSON());

const HELP = commands.map((c) => `\`/${c.name}\` ${c.description}${ADMIN.includes(c.name) ? ' (admin)' : ''}`).join('\n');
const GUIDE = [
  '**Admin**', '1. `/setup` channels banao', '2. `/setowner` har team ka owner', '3. `/setlogo` logos (testing mein `/testmode on:True`)',
  '4. `/next` auction shuru', '', '**Team Owner**', '🔨 Bid • 🚀 Jump • ✏️ Custom Bid • ⏭️ Skip', '📋 My Squad • 🏆 Status • ℹ️ Details',
].join('\n');
const RULES = `• Budget: ${money(C.purse)} har team\n• Squad: max ${C.maxSquad}, overseas max ${C.maxOverseas}\n• Har bid par timer ${C.timer}s\n• Sirf team owner bid laga sakta hai`;

function board() {
  const bar = (left) => { const k = Math.max(0, Math.min(10, Math.round((left / C.purse) * 10))); return '▰'.repeat(k) + '▱'.repeat(10 - k); };
  const rows = [...C.teams].sort((x, y) => data.teams[y].purse - data.teams[x].purse).map((n) => {
    const t = data.teams[n];
    return `${style(n)[1]} **${n}**\n\`${bar(t.purse)}\` **${money(t.purse)}**\n-# 👥 ${t.squad.length}/${C.maxSquad}  •  ✈️ ${t.squad.filter((p) => p.overseas).length}/${C.maxOverseas}  •  💸 ${money(t.squad.reduce((sum, p) => sum + p.price, 0))} kharch`;
  });
  return card('🏆  TEAM STATUS', rows.join('\n\n'), 0xd4af37);
}

async function handle(i) {
  const deny = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
  const show = (title, text, color) => i.reply({ embeds: [card(title, text, color)] });

  if (i.isAutocomplete?.()) {
    const typed = i.options.getFocused().toLowerCase();
    return i.respond(players().filter((p) => !find(p.name) && p.name.toLowerCase().includes(typed))
      .slice(0, 25).map((p) => ({ name: p.name, value: p.name })));
  }
  if (i.isModalSubmit?.() && i.customId.startsWith('custom:')) {
    if (!auction || i.customId !== `custom:${auction.id}` || auction.paused) return deny('Bidding band hai.');
    const mine = Object.entries(data.teams).find(([, t]) => t.owner === i.user.id);
    if (!mine) return deny('Aap kisi team ke owner nahi ho.');
    if (auction.team === mine[0]) return deny('Highest bid pehle hi aap ki hai.');
    const value = Math.round(Number(i.fields.getTextInputValue('crore')) * 100);
    const least = auction.team ? auction.bid + 5 : auction.base;
    if (!(value >= least)) return deny(`Kam se kam ${money(least)} likho (sirf number).`);
    const why = blocked(mine[1], auction.player, value);
    if (why) return deny(why);
    place(mine[0], value);
    await deny(`✅ Bid lag gayi: ${money(value)}`);
    return auction?.message?.edit(view());
  }
  if (i.isModalSubmit?.()) {
    if (!auction || i.customId !== `sealed:${auction.id}` || auction.paused) return deny('Bidding band hai.');
    const mine = Object.entries(data.teams).find(([, t]) => t.owner === i.user.id);
    if (!mine) return deny('Aap kisi team ke owner nahi ho.');
    const value = Math.round(Number(i.fields.getTextInputValue('crore')) * 100);
    if (!(value >= auction.base)) return deny(`Kam se kam ${money(auction.base)} likho (sirf number).`);
    const why = blocked(mine[1], auction.player, value);
    if (why) return deny(why);
    auction.bids[mine[0]] = value;
    save();
    return deny(`🤫 Aap ki secret bid: ${money(value)}`);
  }

  if (i.isButton()) {
    if (i.customId === 'board') return i.reply({ embeds: [board()], flags: MessageFlags.Ephemeral });
    if (i.customId === 'info') {
      if (!auction) return deny('Koi auction nahi chal raha.');
      const p = info(auction.player);
      const mine = Object.entries(data.teams).find(([, t]) => t.owner === i.user.id);
      const lines = [`Role: **${p.role}**`, `Type: **${p.overseas ? 'Overseas' : 'Local'}**`,
        `Set: **${label(auction)}**`, `Base: **${money(auction.base)}**`];
      if (mine) lines.push('', `${style(mine[0])[1]} **${mine[0]}**`, `Max bid: **${money(mine[1].purse)}**`,
        `Khali slots: **${C.maxSquad - mine[1].squad.length}**`);
      return i.reply({ flags: MessageFlags.Ephemeral, embeds: [card(`ℹ️ ${auction.player}`, lines.join('\n'))] });
    }
    if (i.customId.startsWith('adm:')) {
      if (!isAdmin(i)) return deny('Sirf admin.');
      audit(i, `button ${i.customId} ${auction?.player ?? ''}`);
      if (!auction) return deny('Yeh auction khatam ho chuka hai.');
      if (i.customId === 'adm:skip') {
        // bids cancel, player unsold list mein; auto mode agle player par chala jata hai
        auction.team = null;
        auction.bids = {};
        await i.deferUpdate();
        return finish();
      }
      if (i.customId === 'adm:hammer') {
        await i.deferUpdate();
        return finish();
      }
      if (auction.paused) {
        auction.paused = false;
        run(auction.left);
      } else {
        stop(auction);
        auction.left = Math.max(5, auction.ends - Math.floor(Date.now() / 1000));
        auction.paused = true;
        save();
      }
      await i.deferUpdate();
      return i.editReply(view());
    }
    if (i.customId.startsWith('cbid:')) {
      if (!auction || i.customId !== `cbid:${auction.id}` || auction.paused) return deny('Abhi bid nahi ho sakti.');
      const input = new TextInputBuilder().setCustomId('crore').setLabel('Bid (Cr), misaal 4.55').setStyle(TextInputStyle.Short);
      return i.showModal(new ModalBuilder().setCustomId(`custom:${auction.id}`).setTitle('Custom Bid')
        .addComponents(new ActionRowBuilder().addComponents(input)));
    }
    if (i.customId.startsWith('skip:')) {
      if (!auction || i.customId !== `skip:${auction.id}` || auction.paused) return deny('Abhi skip nahi ho sakta.');
      const mine = Object.entries(data.teams).find(([, t]) => t.owner === i.user.id);
      if (!mine) return deny('Aap kisi team ke owner nahi ho.');
      if (auction.team === mine[0]) return deny('Highest bid aap ki hai, skip nahi kar sakte.');
      auction.passed ??= [];
      if (auction.passed.includes(mine[0])) return deny('Aap pehle hi skip kar chuke ho.');
      auction.passed.push(mine[0]);
      const waiting = Object.entries(data.teams)
        .filter(([n, t]) => t.owner && n !== auction.team && !auction.passed.includes(n));
      if (!waiting.length) {
        await i.deferUpdate();
        return finish();
      }
      save();
      await i.deferUpdate();
      return i.editReply(view());
    }
    if (i.customId === 'mine') {
      const mine = Object.entries(data.teams).find(([, t]) => t.owner === i.user.id);
      if (!mine) return deny('Aap kisi team ke owner nahi ho.');
      const list = mine[1].squad.map((p, n) => `\`${n + 1}.\` ${p.name} — **${money(p.price)}**`);
      return i.reply({ flags: MessageFlags.Ephemeral, embeds: [card(`${style(mine[0])[1]} ${mine[0]}`,
        `💰 Purse: **${money(mine[1].purse)}**\n\n${list.join('\n') || 'Squad khali hai.'}`, style(mine[0])[0])] });
    }
    if (!auction || ![`bid:${auction.id}`, `jump:${auction.id}`].includes(i.customId)) return deny('Yeh auction khatam ho chuka hai.');
    if (auction.paused) return deny('Auction paused hai.');
    const entry = Object.entries(data.teams).find(([, t]) => t.owner === i.user.id);
    if (!entry) return deny('Aap kisi team ke owner nahi ho.');
    const [name, t] = entry;
    if (auction.mode === 'blind') {
      const input = new TextInputBuilder().setCustomId('crore').setLabel('Bid (Cr)').setStyle(TextInputStyle.Short);
      return i.showModal(new ModalBuilder().setCustomId(`sealed:${auction.id}`).setTitle('Secret Bid')
        .addComponents(new ActionRowBuilder().addComponents(input)));
    }
    if (auction.mode === 'dutch') {
      const why = blocked(t, auction.player, auction.bid);
      if (why) return deny(why);
      auction.team = name;
      await i.deferUpdate();
      return finish();
    }
    if (auction.team === name) return deny('Highest bid pehle hi aap ki hai.');
    const amount = i.customId.startsWith('jump:') ? jumpBid() : minBid();
    const why = blocked(t, auction.player, amount);
    if (why) return deny(why);
    place(name, amount);
    await i.deferUpdate();
      return i.editReply(view());
  }

  const c = i.commandName;
  if (ADMIN.includes(c) && !isAdmin(i)) return deny('Sirf admin.');
  if (ADMIN.includes(c)) audit(i, `/${c} ${[i.options.getString('team'), i.options.getString('player')].filter(Boolean).join(' ')}`);
  if (data.ended && ['next', 'auction', 'start', 'dutch', 'blind', 'sign', 'unsoldround'].includes(c)) return deny('Auction khatam ho chuka hai. /reset se naya shuru karo.');
  const teamName = i.options.getString('team');
  const player = i.options.getString('player')?.trim();
  const price = Math.round((i.options.getNumber('crore') ?? 0) * 100);

  if (c === 'addplayer') {
    if (players().some((p) => same(p.name, player))) return deny('Player pehle se list mein hai.');
    const image = i.options.getString('image') ?? '';
    if (image && !image.startsWith('https://')) return deny('Image ka link https:// se shuru hona chahiye.');
    (data.players ??= []).push({ name: player, role: i.options.getString('role'), base: price, image,
      overseas: !!i.options.getBoolean('overseas'), u23: !!i.options.getBoolean('u23') });
    save();
    return show('➕ Player Added', `**${player}** • Base ${money(price)}`);
  }
  if (c === 'reset') {
    if (!i.options.getBoolean('confirm')) return deny('Reset nahi hua. confirm: True chuno.');
    const a = auction;
    auction = null;
    if (a) stop(a);
    for (const t of Object.values(data.teams)) Object.assign(t, { purse: C.purse, squad: [] });
    Object.assign(data, { unsold: [], half: [], history: [], locked: [], order: [], comeback: false, ended: false });
    for (const t of Object.values(data.teams)) t.signings = 0;
    stopAuto(); // save bhi karta hai
    await a?.message?.edit({ components: [] });
    return show('♻️ New Auction', `Sab squads khali, har team ka budget ${money(C.purse)}. Owners aur logos barqarar.`);
  }
  if (c === 'setbudget') {
    if (auction) return deny('Chalte auction mein budget nahi badal sakte.');
    data.teams[teamName].purse = price;
    save();
    return show('💰 Budget Updated', `**${teamName}**: ${money(price)}`);
  }
  if (c === 'removeowner') {
    data.teams[teamName].owner = null;
    save();
    return show('👤 Owner Removed', `**${teamName}** ka ab koi owner nahi.`, YELLOW);
  }
  if (c === 'setlogo') {
    const link = i.options.getString('link').trim();
    if (!link.startsWith('https://')) return deny('Link https:// se shuru hona chahiye.');
    (data.logos ??= {})[teamName] = link;
    save();
    return deny(`🖼️ ${teamName} ka logo save ho gaya.`);
  }
  if (c === 'setcategory') {
    if (!players().some((p) => same(p.name, player))) return deny('Yeh player list mein nahi.');
    const category = i.options.getString('category');
    (data.categories ??= {})[player.toLowerCase()] = category;
    save();
    return deny(`✅ ${player}: ${category} (${money(CAT[category][0])})`);
  }
  if (c === 'start') {
    if (auto) return deny('Auto auction pehle se on hai.');
    if (!auction && !nextPlayer()) return deny('List khatam. /addplayer ya /unsoldround use karo.');
    auto = { channel: i.channel };
    await show('🔴 LIVE AUCTION', `Auction shuru! Har player ke baad agla ${GAP} second mein.`, RED);
    return autoNext();
  }
  if (c === 'stop') {
    stopAuto();
    return show('⏹️ Auto Mode Off', 'Naya player khud nahi aayega.', YELLOW);
  }
  if (c === 'unsoldround') {
    if (data.comeback) return deny('Comeback round sirf ek dafa hota hai.');
    if (auction || queueList().length) return deny('Pehle main auction ki list khatam karo (/queue).');
    const n = data.unsold.length;
    data.comeback = true;
    data.order = [];
    data.half = [...new Set([...(data.half ?? []), ...data.unsold])];
    data.unsold = [];
    save();
    return show('♻️ Unsold Round', `${n} players aadhi base price par wapas. \`/start\` chalao.`);
  }
  if (c === 'top') {
    const all = Object.entries(data.teams).flatMap(([n, t]) => t.squad.map((p) => ({ ...p, n })))
      .sort((a, b) => b.price - a.price).slice(0, 10);
    return show('🐋 Top Buys', all.map((p, k) => `\`${k + 1}.\` **${p.name}** — ${money(p.price)} ${style(p.n)[1]} ${p.n}`).join('\n') || 'Abhi koi sale nahi.');
  }
  if (c === 'dutch' || c === 'blind') {
    if (auction) return deny('Ek auction pehle se chal raha hai.');
    if (find(player)) return deny('Player pehle hi kisi squad mein hai.');
    const floor = Math.round((i.options.getNumber('min') ?? 0) * 100);
    if (c === 'dutch' && floor >= price) return deny('min, crore se kam hona chahiye.');
    stopAuto();
    auction = create(i.id, info(player).name, price);
    return launch(i, { mode: c, floor, step: Math.ceil((price - floor) / 10) });
  }
  if (c === 'setimage') {
    const link = i.options.getString('link').trim();
    if (!link.startsWith('https://')) return deny('Link https:// se shuru hona chahiye.');
    if (!players().some((p) => same(p.name, player))) return deny('Yeh player list mein nahi.');
    (data.images ??= {})[player.toLowerCase()] = link;
    save();
    return deny('🖼️ Photo save ho gayi.');
  }
  if (c === 'queue') {
    const list = queueList().slice(0, 25).map((p, k) => `\`${k + 1}.\` ${p.name} • ${p.category} • ${p.role} • ${money(p.base)}`);
    return show(data.comeback ? '🔁 Comeback Queue' : '📋 Main Queue', list.join('\n') || 'Queue khali hai.');
  }
  if (c === 'move') {
    const names = queueList().map((p) => p.name);
    const from = names.findIndex((n) => same(n, player));
    if (from < 0) return deny('Yeh player queue mein nahi.');
    const [moved] = names.splice(from, 1);
    const to = i.options.getInteger('position');
    names.splice(to - 1, 0, moved);
    data.order = names;
    audit(i, `queue: ${moved} ${from + 1} → ${to}`);
    return show('↕️ Queue Updated', `**${moved}**: ${from + 1} → ${to}`);
  }
  if (c === 'audit') return i.reply({ flags: MessageFlags.Ephemeral, embeds: [card('🧾 Admin Log', (data.audit ?? []).slice(-20).join('\n') || 'Khali')] });
  if (c === 'end') {
    const short = C.teams.filter((n) => data.teams[n].squad.length !== C.maxSquad);
    if (auction) return deny('Pehle chalta auction khatam karo.');
    if (short.length) return deny(`Roster poore nahi (${C.maxSquad}): ${short.join(', ')}`);
    if (!i.options.getBoolean('confirm')) return deny('confirm: True chuno.');
    data.ended = true;
    stopAuto();
    return i.reply({ embeds: [card('🏁 Auction Ended', 'Sab roster final hain.'), board()] });
  }
  if (c === 'help') return show('❓ Help', HELP);
  if (c === 'status') return i.reply({ embeds: [board()] });
  if (c === 'history') return show('📜 History', data.history.slice(-15).join('\n') || 'Abhi kuch nahi.');
  if (c === 'squad') {
    const list = data.teams[teamName].squad.map((p, n) => `${n + 1}. ${p.name} — ${money(p.price)}`);
    const e = card(`${style(teamName)[1]} ${teamName}`,
      `💰 Purse: **${money(data.teams[teamName].purse)}**\n\n${list.join('\n') || 'Squad khali hai.'}`, style(teamName)[0]);
    if (logo(teamName)) e.setThumbnail(logo(teamName));
    return i.reply({ embeds: [e] });
  }
  if (c === 'setup') {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const all = await i.guild.channels.fetch();
    const category = all.find((ch) => ch?.type === ChannelType.GuildCategory && ch.name === C.name)
      ?? await i.guild.channels.create({ name: C.name, type: ChannelType.GuildCategory });
    const channel = async (name) => all.find((ch) => ch?.name === name && ch.type === ChannelType.GuildText)
      ?? i.guild.channels.create({ name, type: ChannelType.GuildText, parent: category.id });
    const post = async (ch, embed) => ({ channel: ch.id, message: (await ch.send({ embeds: [embed] })).id });
    await channel('auction');
    await channel('history');
    await post(await channel('help'), card('❓ How to Play', GUIDE));
    await post(await channel('help'), card('📖 All Commands', HELP));
    await post(await channel('rules'), card('📘 Rules', RULES));
    data.boards = { teams: await post(await channel('teams'), board()), squad: {} };
    const squad = await channel('squad');
    for (const n of C.teams) data.boards.squad[n] = await post(squad, squadCard(n));
    save();
    return i.editReply('✅ Channels aur live boards tayyar hain.');
  }
  if (c === 'testmode') {
    data.testMode = i.options.getBoolean('on');
    save();
    return show('🧪 Test Mode', data.testMode ? 'ON: logos ke baghair auction chalega.' : 'OFF: sab team logos lazmi.', YELLOW);
  }
  if (c === 'setowner') {
    const user = i.options.getUser('user');
    for (const t of Object.values(data.teams)) if (t.owner === user.id) t.owner = null;
    data.teams[teamName].owner = user.id;
    save();
    return show('✅ Team Assigned', `${user} ab **${teamName}** ka owner hai 🎉`);
  }
  if (['next', 'auction', 'start', 'dutch', 'blind'].includes(c) && noLogo().length) {
    return deny(`Pehle /setlogo se in teams ke logo lagao: ${noLogo().join(', ')}`);
  }
  const chosen = c === 'next' ? i.options.getString('category') : null;
  const set = chosen === 'All' ? null : chosen ?? auto?.category ?? null;
  // auction chal raha ho to sirf set badlo, agla player us set se aayega
  if (chosen && auction) {
    auto = { channel: i.channel, category: set };
    save();
    return show('🔁 Set Changed', `Is player ke baad **${chosen}** players aayenge.`);
  }
  if (c === 'next' || c === 'auction') {
    if (auction) return deny('Ek auction pehle se chal raha hai.');
    if (c === 'next') {
      const p = nextPlayer(set);
      if (!p) return deny(`${set ?? 'List'} mein koi player baqi nahi. Dusri category chuno ya /unsoldround.`);
      auto = { channel: i.channel, category: set }; // is ke baad agla player khud aayega
      return open(i, p.name, p.base);
    }
    if (find(player)) return deny('Player pehle hi kisi squad mein hai.');
    if (locked(player)) return deny('Comeback mein unsold: player hamesha ke liye locked hai.');
    const p = info(player);
    if (!price && !p.base) return deny('Yeh player list mein nahi, crore bhi likho.');
    return open(i, p.name, price || p.base);
  }
  if (c === 'sign') {
    if (find(player) || (auction && same(auction.player, player))) return deny('Player available nahi.');
    if (auction?.team === teamName) return deny('Pehle chalta auction khatam hone do.');
    const t = data.teams[teamName];
    const done = t.signings ?? 0;
    if (done >= 3) return deny('3 direct signings ho chuki hain.');
    if (locked(player)) return deny('Yeh player locked hai.');
    const free = done > 0; // sirf pehli signing purse se kat-ti hai
    const why = blocked(free ? { ...t, purse: Infinity } : t, player, price);
    if (why) return deny(why);
    const { overseas = false } = info(player);
    if (!free) t.purse -= price;
    t.squad.push({ name: info(player).name, price, overseas, signed: true, free });
    t.signings = done + 1;
    data.unsold = data.unsold.filter((n) => !same(n, player));
    log(`SIGNED ${done + 1}/3: ${player} → ${teamName}, ${money(price)}${free ? ' (purse se bahar)' : ''}`);
    const deal = { player: info(player).name, team: teamName, bid: price, base: info(player).base ?? price };
    const signed = card('✍️  DIRECT SIGNING', `## ${deal.player}\n${style(teamName)[1]} **${teamName}** ne **${money(price)}** mein sign kiya`, style(teamName)[0])
      .setImage('attachment://sold.png');
    await i.deferReply();
    return i.editReply({ embeds: [signed], files: [poster(deal, 'SIGNED')] });
  }
  if (c === 'release') {
    const entry = find(player);
    if (!entry) return deny('Player kisi squad mein nahi.');
    const [name, t] = entry;
    const [p] = t.squad.splice(t.squad.findIndex((x) => same(x.name, player)), 1);
    if (!p.free) t.purse += p.price;
    if (p.signed) t.signings -= 1;
    log(`RELEASED: ${p.name} (${name})`);
    return show('🔄 Released to Auction', `**${p.name}** wapas auction pool mein. ${name} ko ${money(p.price)} wapas.`, YELLOW);
  }

  if (!auction) return deny('Koi auction nahi chal raha.');
  if (c === 'pause') {
    if (auction.paused) return deny('Pehle se paused hai.');
    stop(auction);
    auction.left = Math.max(5, auction.ends - Math.floor(Date.now() / 1000));
    auction.paused = true;
    const hours = i.options.getNumber('hours');
    auction.resumeAt = hours ? Date.now() + hours * 3600000 : null;
    save();
    await auction.message?.edit(view());
    return show('⏸️ Auction Paused', 'Admin ne auction rok diya hai.', YELLOW);
  }
  if (c === 'resume') {
    if (!auction.paused) return deny('Auction paused nahi.');
    auction.paused = false;
    auction.resumeAt = null;
    run(auction.left);
    await auction.message?.edit(view());
    return show('▶️ Auction Resumed', 'Bidding dobara shuru.');
  }
  const a = auction;
  stopAuto();
  stop(a);
  auction = null;
  save();
  await a.message?.edit({ components: [] });
  return show('🚫 Cancelled', `${a.player} ka auction cancel.`, RED);
}

async function main() {
  const mongo = new MongoClient(MONGODB_URI);
  await mongo.connect();
  store = mongo.db('pslbot').collection('ppa');
  data = (await store.findOne({ _id: GUILD_ID })) ?? fresh();
  if (PORT) require('http').createServer((q, res) => res.end('OK')).listen(PORT);
  client = new Client({ intents: [GatewayIntentBits.Guilds] });
  client.on('error', (e) => console.error('Discord error:', e));
  process.on('unhandledRejection', (e) => console.error('Unhandled:', e));
  // watchdog: timer kisi wajah se reh jaye to auction atka na rahe
  setInterval(() => {
    if (auction?.paused && auction.resumeAt && Date.now() >= auction.resumeAt) {
      auction.paused = false;
      auction.resumeAt = null;
      run(auction.left);
      auction.message?.edit(view()).catch(console.error);
    }
    if (auction && !auction.paused && auction.mode !== 'dutch' && Date.now() / 1000 > auction.ends + 8) {
      stop(auction);
      finish().catch(console.error);
    }
  }, 5000);
  client.once('clientReady', async () => {
    console.log(`Online: ${client.user.tag}`);
    const saved = data.active;
    if (data.autoChannel) {
      const channel = await client.channels.fetch(data.autoChannel).catch(() => null);
      if (channel) auto = { channel, category: data.autoCategory };
      if (auto && !saved?.messageId) return autoNext().catch(console.error);
    }
    if (!saved?.messageId || auction) return;
    try {
      const channel = await client.channels.fetch(saved.channelId);
      const message = await channel.messages.fetch(saved.messageId);
      auction = { ...saved, message };
      if (!auction.paused) run(auction.mode === 'blind' ? 60 : C.timer);
      await message.edit(view());
      console.log(`Auction bahal: ${auction.player}`);
    } catch (e) { console.error('Recovery fail:', e); }
  });
  client.on('interactionCreate', (i) => {
    if (i.isButton() || i.isChatInputCommand() || i.isModalSubmit() || i.isAutocomplete()) handle(i).catch(console.error);
  });
  await new REST().setToken(DISCORD_TOKEN)
    .put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
  await client.login(DISCORD_TOKEN);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { handle, finish, commands, get data() { return data; } };
