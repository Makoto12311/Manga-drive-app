const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { Octokit } = require("@octokit/rest");
const http = require('http');

function makeSlug(title) {
    return String(title)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

const PRIMARY_GENRES = [
    'Action',
    'Adventure',
    'Boys Love',
    'Comedy',
    'Demons',
    'Drama',
    'Ecchi',
    'Fantasy',
    'Girls Love',
    'Harem',
    'Historical',
    'Horror',
    'Isekai',
    'Josei',
    'Magic',
    'Martial Arts',
    'Mecha',
    'Mystery',
    'Psychological',
    'Romance',
    'School',
    'Sci-Fi',
    'Seinen',
    'Shoujo',
    'Shounen'
];

// Merge the primary genre dropdown value with the free-text genres field,
// trimming blanks and removing case-insensitive duplicates.
function mergeGenres(primaryGenre, genresRaw) {
    const merged = [];
    const seen = new Set();

    const add = (value) => {
        const label = String(value || '').trim();
        if (!label) return;

        const key = label.toLowerCase();
        if (seen.has(key)) return;

        seen.add(key);
        merged.push(label);
    };

    add(primaryGenre);

    String(genresRaw || '')
        .split(',')
        .forEach(add);

    return merged;
}

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const REPO_OWNER = 'Makoto12311';
const REPO_NAME = 'Manga-drive';
const GUILD_ID = process.env.GUILD_ID || 'YOUR_MANGA_SERVER_ID_HERE';
const ANNOUNCE_CHANNEL_ID = process.env.ANNOUNCE_CHANNEL_ID;
const SITE_URL = 'https://mangadrive.vercel.app/?series=';

if (!process.env.GUILD_ID) {
    console.warn('⚠️  GUILD_ID is not set — slash commands will not register. Set the GUILD_ID environment variable to your Discord server ID.');
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const octokit = new Octokit({ auth: GITHUB_TOKEN });

const commands = [
    // 1. ADD NEW MANGA/MANHWA SERIES
    new SlashCommandBuilder()
        .setName('addseries')
        .setDescription('Adds a brand new manga or manhwa series to Manga-Drive!')
        .addStringOption(opt => opt.setName('title').setDescription('Exact title of the series').setRequired(true))
        .addStringOption(opt => opt.setName('cover').setDescription('Direct link to the 2:3 cover image').setRequired(true))
        .addStringOption(opt => opt.setName('type').setDescription('Manga or Manhwa').setRequired(true)
            .addChoices({ name: 'Manga', value: 'Manga' }, { name: 'Manhwa', value: 'Manhwa' }))
        .addStringOption(opt => opt.setName('status').setDescription('Ongoing or Completed').setRequired(true)
            .addChoices({ name: 'Ongoing', value: 'Ongoing' }, { name: 'Completed', value: 'Completed' }))
        .addStringOption(opt => opt.setName('genres').setDescription('Extra comma-separated genres (e.g. Slice of Life, Supernatural)').setRequired(false))
        .addStringOption(opt => {
            const option = opt
                .setName('primary_genre')
                .setDescription('Main genre for this series')
                .setRequired(false);

            PRIMARY_GENRES.forEach(genre => {
                option.addChoices({ name: genre, value: genre });
            });

            return option;
        })
        .addStringOption(opt => opt.setName('synopsis').setDescription('Short story summary').setRequired(false))
        .addBooleanOption(opt => opt.setName('nsfw').setDescription('Mark this series as 18+?').setRequired(false)),

    // 2. ADD CHAPTER TO EXISTING SERIES
    new SlashCommandBuilder()
        .setName('addchapter')
        .setDescription('Adds a new chapter of page images to an existing series.')
        .addStringOption(opt => opt.setName('series_title').setDescription('Exact title of the series').setRequired(true))
        .addStringOption(opt => opt.setName('chapter_title').setDescription('e.g. Chapter 1 - The Beginning').setRequired(true))
        .addStringOption(opt => opt.setName('pages').setDescription('Comma-separated direct image links for online reader').setRequired(true)),

    // 3. EDIT EXISTING SERIES
    new SlashCommandBuilder()
        .setName('editseries')
        .setDescription('Updates cover, status, genres, synopsis, or 18+ tag for a series.')
        .addStringOption(opt => opt.setName('target_title').setDescription('Exact current title of the series').setRequired(true))
        .addStringOption(opt => opt.setName('new_cover').setDescription('New cover image URL').setRequired(false))
        .addStringOption(opt => opt.setName('new_status').setDescription('Update status').setRequired(false)
            .addChoices({ name: 'Ongoing', value: 'Ongoing' }, { name: 'Completed', value: 'Completed' }))
        .addStringOption(opt => opt.setName('new_genres').setDescription('New comma-separated genres').setRequired(false))
        .addStringOption(opt => opt.setName('new_synopsis').setDescription('New synopsis').setRequired(false))
        .addBooleanOption(opt => opt.setName('new_nsfw').setDescription('Update 18+ tag').setRequired(false)),

    // 4. DELETE SERIES OR SPECIFIC CHAPTER
    new SlashCommandBuilder()
        .setName('deleteseries')
        .setDescription('Removes an entire series from Manga-Drive.')
        .addStringOption(opt => opt.setName('name').setDescription('Exact title of the series to delete').setRequired(true))
].map(cmd => cmd.toJSON());

const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);

(async () => {
    try {
        await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
        console.log('Successfully registered Manga-Drive slash commands!');
    } catch (error) {
        console.error('Slash command registration failed:', error);
    }
})();

// Helper to safely read and update `const mangaData = [...];` inside index.html
async function updateCatalogInGitHub(mutatorFn, commitMessage) {
    const { data: fileData } = await octokit.repos.getContent({
        owner: REPO_OWNER,
        repo: REPO_NAME,
        path: 'index.html'
    });

    const content = Buffer.from(fileData.content, 'base64').toString('utf-8');
    const marker = 'const mangaData = ';
    const startIdx = content.indexOf(marker);
    if (startIdx === -1) throw new Error('Could not find "const mangaData = " in index.html');

    const jsonStart = startIdx + marker.length;
    const endIdx = content.indexOf(';//END_MANGA_DATA', jsonStart);
    if (endIdx === -1) throw new Error('Could not find ";//END_MANGA_DATA" marker in index.html');

    const rawJson = content.substring(jsonStart, endIdx).trim();
    const catalog = JSON.parse(rawJson);

    const resultMessage = mutatorFn(catalog);

    const updatedJson = JSON.stringify(catalog, null, 2);
    const updatedHtml = content.substring(0, jsonStart) + updatedJson + content.substring(endIdx);

    await octokit.repos.createOrUpdateFileContents({
        owner: REPO_OWNER,
        repo: REPO_NAME,
        path: 'index.html',
        message: commitMessage,
        content: Buffer.from(updatedHtml).toString('base64'),
        sha: fileData.sha
    });

    return resultMessage;
}

// Posts a release announcement embed to ANNOUNCE_CHANNEL_ID (if configured).
// Never throws, so a failed announcement can't break a successful command.
async function announceRelease({ series, chapterTitle = null }) {
    if (!ANNOUNCE_CHANNEL_ID) return;

    try {
        const channel = await client.channels.fetch(ANNOUNCE_CHANNEL_ID);

        if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
            console.warn('⚠️  ANNOUNCE_CHANNEL_ID does not point to a sendable text channel — skipping announcement.');
            return;
        }

        const link = `${SITE_URL}${series.id}`;
        const fields = [
            { name: 'Series', value: series.title, inline: true },
            { name: 'Type', value: series.type || 'Unknown', inline: true }
        ];

        if (chapterTitle) {
            fields.push({ name: 'Chapter', value: chapterTitle, inline: true });
        }

        fields.push({ name: 'Read Now', value: `[Open on Manga-Drive](${link})` });

        const embed = new EmbedBuilder()
            .setColor(chapterTitle ? 0x5865F2 : 0x57F287)
            .setTitle(chapterTitle ? `📖 New Chapter: ${chapterTitle}` : `📚 New Series: ${series.title}`)
            .setURL(link)
            .setDescription(`**${series.title}**`)
            .addFields(...fields);

        if (series.cover) embed.setThumbnail(series.cover);

        await channel.send({ embeds: [embed] });
    } catch (error) {
        console.error('Release announcement failed:', error);
    }
}

client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand()) return;
    await interaction.deferReply();

    try {
        if (interaction.commandName === 'addseries') {
            const title = interaction.options.getString('title');
            const cover = interaction.options.getString('cover');
            const type = interaction.options.getString('type');
            const status = interaction.options.getString('status');
            const primaryGenre = interaction.options.getString('primary_genre') || '';
            const genresRaw = interaction.options.getString('genres') || '';
            const synopsis = interaction.options.getString('synopsis') || 'No synopsis added yet.';
            const is18Plus = interaction.options.getBoolean('nsfw') || false;

            const genres = mergeGenres(primaryGenre, genresRaw);

            let announcement = null;

            const reply = await updateCatalogInGitHub((catalog) => {
                if (catalog.some(s => s.title.toLowerCase() === title.toLowerCase())) {
                    throw new Error(`Series "${title}" already exists!`);
                }
                const newSeries = {
                    id: makeSlug(title),
                    title,
                    type,
                    status,
                    is18Plus,
                    genres,
                    cover,
                    synopsis,
                    chapters: []
                };
                catalog.unshift(newSeries);
                announcement = { series: newSeries };
                return `✅ **Added Series:** **${title}** (${type} · ${status}) is now live on Manga-Drive!`;
            }, `🤖 Bot Added Series: ${title}`);

            await interaction.editReply(reply);
            if (announcement) await announceRelease(announcement);
        }

        if (interaction.commandName === 'addchapter') {
            const seriesTitle = interaction.options.getString('series_title');
            const chapterTitle = interaction.options.getString('chapter_title');
            const pagesRaw = interaction.options.getString('pages') || '';

            const pages = pagesRaw
                .split(',')
                .map(p => p.trim())
                .filter(Boolean);

            if (!pages.length) {
                return interaction.editReply('❌ Please provide at least one direct image link in `pages`.');
            }

            let announcement = null;

            const reply = await updateCatalogInGitHub((catalog) => {
                const series = catalog.find(s => s.title.toLowerCase() === seriesTitle.toLowerCase());
                if (!series) throw new Error(`Could not find any series named "${seriesTitle}".`);

                series.chapters = series.chapters || [];
                series.chapters.push({
                    title: chapterTitle,
                    pages
                });

                announcement = { series, chapterTitle };

                const pageInfo = `${pages.length} page${pages.length === 1 ? '' : 's'}`;
                return `📖 **Chapter Added!** **${chapterTitle}** (${pageInfo}) added to **${series.title}**.`;
            }, `🤖 Bot Added Chapter: ${seriesTitle} - ${chapterTitle}`);

            await interaction.editReply(reply);
            if (announcement) await announceRelease(announcement);
        }

        if (interaction.commandName === 'editseries') {
            const targetTitle = interaction.options.getString('target_title');
            const newCover = interaction.options.getString('new_cover');
            const newStatus = interaction.options.getString('new_status');
            const newGenres = interaction.options.getString('new_genres');
            const newSynopsis = interaction.options.getString('new_synopsis');
            const newNsfw = interaction.options.getBoolean('new_nsfw');

            const reply = await updateCatalogInGitHub((catalog) => {
                const series = catalog.find(s => s.title.toLowerCase() === targetTitle.toLowerCase());
                if (!series) throw new Error(`Could not find any series named "${targetTitle}".`);

                if (newCover) series.cover = newCover;
                if (newStatus) series.status = newStatus;
                if (newGenres) series.genres = newGenres.split(',').map(g => g.trim()).filter(Boolean);
                if (newSynopsis) series.synopsis = newSynopsis;
                if (newNsfw !== null) series.is18Plus = newNsfw;
                return `🔄 **Updated Series:** **${series.title}** has been updated on Manga-Drive.`;
            }, `🤖 Bot Updated Series: ${targetTitle}`);

            await interaction.editReply(reply);
        }

        if (interaction.commandName === 'deleteseries') {
            const targetTitle = interaction.options.getString('name');

            const reply = await updateCatalogInGitHub((catalog) => {
                const idx = catalog.findIndex(s => s.title.toLowerCase() === targetTitle.toLowerCase());
                if (idx === -1) throw new Error(`Could not find any series named "${targetTitle}".`);

                const removed = catalog.splice(idx, 1)[0];
                return `🗑️ **Deleted:** **${removed.title}** has been removed from Manga-Drive.`;
            }, `🤖 Bot Deleted Series: ${targetTitle}`);

            await interaction.editReply(reply);
        }

        const knownCommands = ['addseries', 'addchapter', 'editseries', 'deleteseries'];
        if (!knownCommands.includes(interaction.commandName)) {
            await interaction.editReply('❓ Unknown command. Please try again.');
        }
    } catch (error) {
        console.error(error);
        await interaction.editReply(`❌ **Error:** ${error.message || 'Failed to update GitHub.'}`);
    }
});

const PORT = Number(process.env.PORT) || 3000;

http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK');
}).listen(PORT, () => {
    console.log(`Health-check server listening on port ${PORT}`);
});

client.login(DISCORD_TOKEN);
