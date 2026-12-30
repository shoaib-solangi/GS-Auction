const {
  Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder: Slash, MessageFlags, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, EmbedBuilder,
} = require('discord.js');
const { MongoClient } = require('mongodb');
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
const info = (name) => players().find((p) => same(p.name, name)) ?? { name, role: 'Player' };

const fresh = () => ({
  teams: Object.fromEntries(C.teams.map((t) => [t, { owner: null, purse: C.purse, squad: [] }])),
  unsold: [], history: [],
});
let data = fresh();
let store = null;
let queue = Promise.resolve();
const save = () => {
  if (!store) return;
  const snapshot = structuredClone(data);
  queue = queue.then(() => store.replaceOne({ _id: GUILD_ID }, snapshot, { upsert: true }))
    .catch((e) => console.error('MongoDB save fail:', e));
};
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
  const { overseas = false, u23 = false } = info(player);
  team.purse -= price;
  team.squad.push({ name: player, price, overseas, u23 });
  data.unsold = data.unsold.filter((n) => !same(n, player));
};

let auction = null;
const minBid = () => (auction.team ? auction.bid + C.increment(auction.bid) : auction.base);

const view = () => {
  const a = auction, p = info(a.player);
  const tags = [p.role, p.overseas ? '✈️ Overseas' : '🇵🇰 Local', p.u23 && '🌱 U23'].filter(Boolean);
  const color = a.paused ? YELLOW : a.team ? style(a.team)[0] : GREEN;
  const embed = card(`🏏  ${a.player.toUpperCase()}`, [
    tags.map((t) => `\`${t}\``).join('  '),
    a.team ? `## 💰 ${money(a.bid)}\n👑 ${style(a.team)[1]} **${a.team}**` : `## 💰 ${money(a.base)}\n*Pehli bid ka intezar...*`,
  ].join('\n'), color).addFields(
    { name: 'Base Price', value: money(a.base), inline: true },
    { name: 'Next Bid', value: money(minBid()), inline: true },
    { name: 'Timer', value: a.paused ? '⏸️ Paused' : `⏳ <t:${a.ends}:R>`, inline: true },
  );
  if (p.image) embed.setImage(p.image);
  const btn = (id, label, emoji, look) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(look);
  const row = new ActionRowBuilder().addComponents(
    btn(`bid:${a.id}`, `Bid ${money(minBid())}`, '🔨', ButtonStyle.Success).setDisabled(a.paused),
    btn('mine', 'My Squad', '📋', ButtonStyle.Primary),
    btn('board', 'Status', '🏆', ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
};

const stop = (a) => { clearTimeout(a.timeout); clearTimeout(a.warn); };

function run(seconds = C.timer) {
  const a = auction;
  stop(a);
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
  let result;
  if (a.team) {
    add(data.teams[a.team], a.player, a.bid);
    result = card('🔨  SOLD!', `## ${a.player}\n${style(a.team)[1]} **${a.team}**`, style(a.team)[0]).addFields(
      { name: 'Final Price', value: `**${money(a.bid)}**`, inline: true },
      { name: 'Purse Left', value: money(data.teams[a.team].purse), inline: true },
      { name: 'Squad', value: `${data.teams[a.team].squad.length}/${C.maxSquad}`, inline: true },
    );
    if (info(a.player).image) result.setThumbnail(info(a.player).image);
    log(`SOLD: ${a.player} → ${a.team}, ${money(a.bid)}`);
  } else {
    if (!data.unsold.includes(a.player)) data.unsold.push(a.player);
    result = card('❌ Unsold', `**${a.player}** par koi bid nahi aayi.`, RED);
    log(`UNSOLD: ${a.player}`);
  }
  await a.message?.edit({ components: [] });
  await a.message?.channel.send({ embeds: [result] });
}

async function open(i, player, base) {
  auction = { id: i.id, player, base, bid: base, team: null, paused: false };
  run();
  const res = await i.reply({ ...view(), withResponse: true });
  if (auction?.id === i.id) auction.message = res.resource.message;
}

const str = (name) => (o) => o.setName(name).setDescription(name).setRequired(true);
const crore = (o) => o.setName('crore').setDescription('Price (Cr)').setRequired(true).setMinValue(0.1);
const team = (o) => str('team')(o).addChoices(...C.teams.map((t) => ({ name: t, value: t })));
const cmd = (name, description) => new Slash().setName(name).setDescription(description);
const ADMIN = ['addplayer', 'setup', 'setowner', 'next', 'auction', 'pause', 'resume', 'cancel', 'sign', 'release'];
const commands = [
  cmd('addplayer', 'Naya player list mein daalo').addStringOption(str('player')).addStringOption(str('role'))
    .addNumberOption(crore)
    .addBooleanOption((o) => o.setName('overseas').setDescription('Overseas?'))
    .addBooleanOption((o) => o.setName('u23').setDescription('Under 23?'))
    .addStringOption((o) => o.setName('image').setDescription('Photo ka https link')),
  cmd('setup', 'Channels aur rules banao'),
  cmd('setowner', 'Team owner set karo').addStringOption(team).addUserOption(str('user')),
  cmd('next', 'List ka agla player'),
  cmd('auction', 'Player auction par lagao').addStringOption(str('player')).addNumberOption(crore),
  cmd('pause', 'Auction roko'), cmd('resume', 'Auction chalao'), cmd('cancel', 'Auction cancel'),
  cmd('sign', 'Direct signing').addStringOption(team).addStringOption(str('player')).addNumberOption(crore),
  cmd('release', 'Player release karo (paisa wapas)').addStringOption(str('player')),
  cmd('status', 'Sab teams ka status'),
  cmd('squad', 'Team ka squad').addStringOption(team),
  cmd('history', 'Aakhri sales'), cmd('help', 'Commands'),
].map((c) => c.toJSON());

const HELP = commands.map((c) => `\`/${c.name}\` ${c.description}${ADMIN.includes(c.name) ? ' (admin)' : ''}`).join('\n');
const RULES = `• Budget: ${money(C.purse)} har team\n• Squad: max ${C.maxSquad}, overseas max ${C.maxOverseas}\n• Har bid par timer ${C.timer}s\n• Sirf team owner bid laga sakta hai`;

function board() {
  return card('🏆  AUCTION STATUS', 'Sab teams ka live hisaab').addFields(C.teams.map((n) => {
    const t = data.teams[n];
    return { name: `${style(n)[1]} ${n}`, inline: true,
      value: `💰 **${money(t.purse)}**\n👥 ${t.squad.length}/${C.maxSquad} • ✈️ ${t.squad.filter((p) => p.overseas).length} • 🌱 ${t.squad.filter((p) => p.u23).length}` };
  }));
}

async function handle(i) {
  const deny = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
  const show = (title, text, color) => i.reply({ embeds: [card(title, text, color)] });

  if (i.isButton()) {
    if (i.customId === 'board') return i.reply({ embeds: [board()], flags: MessageFlags.Ephemeral });
    if (i.customId === 'mine') {
      const mine = Object.entries(data.teams).find(([, t]) => t.owner === i.user.id);
      if (!mine) return deny('Aap kisi team ke owner nahi ho.');
      const list = mine[1].squad.map((p, n) => `\`${n + 1}.\` ${p.name} — **${money(p.price)}**`);
      return i.reply({ flags: MessageFlags.Ephemeral, embeds: [card(`${style(mine[0])[1]} ${mine[0]}`,
        `💰 Purse: **${money(mine[1].purse)}**\n\n${list.join('\n') || 'Squad khali hai.'}`, style(mine[0])[0])] });
    }
    if (!auction || i.customId !== `bid:${auction.id}`) return deny('Yeh auction khatam ho chuka hai.');
    if (auction.paused) return deny('Auction paused hai.');
    const entry = Object.entries(data.teams).find(([, t]) => t.owner === i.user.id);
    if (!entry) return deny('Aap kisi team ke owner nahi ho.');
    const [name, t] = entry;
    if (auction.team === name) return deny('Highest bid pehle hi aap ki hai.');
    const amount = minBid();
    const why = blocked(t, auction.player, amount);
    if (why) return deny(why);
    auction.bid = amount;
    auction.team = name;
    run();
    return i.update(view());
  }

  const c = i.commandName;
  if (ADMIN.includes(c) && !i.memberPermissions.has(PermissionFlagsBits.Administrator)) return deny('Sirf admin.');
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
  if (c === 'help') return show('❓ Help', HELP);
  if (c === 'status') return i.reply({ embeds: [board()] });
  if (c === 'history') return show('📜 History', data.history.slice(-15).join('\n') || 'Abhi kuch nahi.');
  if (c === 'squad') {
    const list = data.teams[teamName].squad.map((p, n) => `${n + 1}. ${p.name} — ${money(p.price)}`);
    return show(`${style(teamName)[1]} ${teamName}`, list.join('\n') || 'Squad khali hai.', style(teamName)[0]);
  }
  if (c === 'setup') {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const all = await i.guild.channels.fetch();
    for (const name of ['auction', 'teams', 'squad', 'history', 'rules', 'help']) {
      if (all.some((ch) => ch?.name === name)) continue;
      const ch = await i.guild.channels.create({ name, type: ChannelType.GuildText });
      if (name === 'rules') await ch.send({ embeds: [card('📘 Rules', RULES)] });
      if (name === 'help') await ch.send({ embeds: [card('❓ Help', HELP)] });
    }
    return i.editReply('✅ Channels tayyar hain.');
  }
  if (c === 'setowner') {
    const user = i.options.getUser('user');
    for (const t of Object.values(data.teams)) if (t.owner === user.id) t.owner = null;
    data.teams[teamName].owner = user.id;
    save();
    return show('✅ Team Assigned', `${user} ab **${teamName}** ka owner hai 🎉`);
  }
  if (c === 'next' || c === 'auction') {
    if (auction) return deny('Ek auction pehle se chal raha hai.');
    if (c === 'next') {
      const p = players().find((x) => !find(x.name) && !data.unsold.includes(x.name));
      return p ? open(i, p.name, p.base) : deny('List khatam. /auction use karo.');
    }
    return find(player) ? deny('Player pehle hi kisi squad mein hai.') : open(i, info(player).name, price);
  }
  if (c === 'sign') {
    if (find(player) || (auction && same(auction.player, player))) return deny('Player available nahi.');
    if (auction?.team === teamName) return deny('Pehle chalta auction khatam hone do.');
    const why = blocked(data.teams[teamName], player, price);
    if (why) return deny(why);
    add(data.teams[teamName], info(player).name, price);
    log(`SIGNED: ${player} → ${teamName}, ${money(price)}`);
    return show('✍️ Direct Signing', `**${player}** ko **${teamName}** ne ${money(price)} mein sign kiya.`);
  }
  if (c === 'release') {
    const entry = find(player);
    if (!entry) return deny('Player kisi squad mein nahi.');
    const [name, t] = entry;
    const [p] = t.squad.splice(t.squad.findIndex((x) => same(x.name, player)), 1);
    t.purse += p.price;
    log(`RELEASED: ${p.name} (${name})`);
    return show('🔄 Released to Auction', `**${p.name}** wapas auction pool mein. ${name} ko ${money(p.price)} wapas.`, YELLOW);
  }

  if (!auction) return deny('Koi auction nahi chal raha.');
  if (c === 'pause') {
    if (auction.paused) return deny('Pehle se paused hai.');
    stop(auction);
    auction.left = Math.max(5, auction.ends - Math.floor(Date.now() / 1000));
    auction.paused = true;
    await auction.message?.edit(view());
    return show('⏸️ Auction Paused', 'Admin ne auction rok diya hai.', YELLOW);
  }
  if (c === 'resume') {
    if (!auction.paused) return deny('Auction paused nahi.');
    auction.paused = false;
    run(auction.left);
    await auction.message?.edit(view());
    return show('▶️ Auction Resumed', 'Bidding dobara shuru.');
  }
  const a = auction;
  stop(a);
  auction = null;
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
  client.once('clientReady', () => console.log(`Online: ${client.user.tag}`));
  client.on('interactionCreate', (i) => {
    if (i.isButton() || i.isChatInputCommand()) handle(i).catch(console.error);
  });
  await new REST().setToken(DISCORD_TOKEN)
    .put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
  await client.login(DISCORD_TOKEN);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { handle, finish, commands, get data() { return data; } };
