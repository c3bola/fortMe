'use strict';

const fs = require('fs');
const path = require('path');
const { isAdmin } = require('../../../utils/databaseUtilsMySQL');
const catalogDb = require('../db/catalogDb'); // NOVO: Importação do Banco de Dados

const CONFIG_PATH = path.join(__dirname, '../config/themeConfig.json');

const DEFAULT_THEME = {
    global: {
        escurecimentoFundoGeral: 5,
        faltaBrilho: 80,
        faltaOpacidade: 0.5,
        escalaFinal: 0.40,
        escalaSprite: 0.85,
        margemExterna: 50,
        espacoEntreItens: 12,
        espacoEntreLinhas: 35,
        espacoGrid: 15,
        maxCols: 12,
        intensidadeGradiente: 20,
        paddingCartasEsq: 15,
        paddingCartasDir: 20
    },
    categorias: {}
};

const NUMERIC_STEPS = {
    escurecimentoFundoGeral: { step: 1, min: 0, max: 100, short: 'FundoBg', desc: 'Escurecimento do fundo global (bg-h.png).' },
    intensidadeGradiente: { step: 5, min: 0, max: 100, short: 'Gradiente Cat.', desc: 'Intensidade da cor de fundo do painel da categoria (0 a 100%).' },
    faltaBrilho: { step: 5, min: 0, max: 100, short: 'Escurece Faltam', desc: 'Define o quão escura fica a silhueta dos elementais que faltam.' },
    faltaOpacidade: { step: 0.1, min: 0.1, max: 1.0, short: 'Alpha Faltam', desc: 'Define a transparência das silhuetas.' },
    escalaFinal: { step: 0.05, min: 0.10, max: 2.00, short: 'Escala', desc: 'Ajusta o tamanho total (zoom) de toda a imagem final.' },
    escalaSprite: { step: 0.05, min: 0.10, max: 2.00, short: 'Sprite', desc: 'Aumenta ou diminui o tamanho do personagem na carta.' },
    margemExterna: { step: 5, min: 0, max: 500, short: 'Margem', desc: 'Espaço em branco ao redor da borda externa da imagem.' },
    espacoEntreItens: { step: 2, min: 0, max: 100, short: 'Esp. Itens', desc: 'Distância horizontal entre uma carta e outra.' },
    espacoEntreLinhas: { step: 5, min: 0, max: 500, short: 'Esp. Categ', desc: 'Distância vertical entre as caixas de categorias diferentes.' },
    espacoGrid: { step: 5, min: 0, max: 200, short: 'Esp. Grid', desc: 'Distância vertical entre as fileiras DENTRO da categoria.' },
    paddingCartasEsq: { step: 5, min: 0, max: 200, short: 'Pad. Esq.', desc: 'Espaçamento inicial (antes da primeira coluna de cartas).' },
    paddingCartasDir: { step: 5, min: 0, max: 200, short: 'Pad. Dir.', desc: 'Espaçamento final (depois da última coluna de cartas).' },
    maxCols: { step: 1, min: 1, max: 24, short: 'Colunas Máx', desc: 'Número limite de cartas exibidas por linha.' }
};

const TEXT_PROPS = {
    'cor_borda': 'corBorda',
    'cor_card': 'gradienteCard',
    'cor_painel': 'gradientePainel',
    'cor_progresso': 'corProgresso'
};

function readTheme() {
    try {
        if (!fs.existsSync(CONFIG_PATH)) {
            fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
            fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_THEME, null, 2));
            return DEFAULT_THEME;
        }
        const data = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
        return { ...DEFAULT_THEME, ...data, global: { ...DEFAULT_THEME.global, ...(data.global || {}) } };
    } catch (e) {
        return DEFAULT_THEME;
    }
}

function writeTheme(theme) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(theme, null, 2));
}

function formatVal(key, val) {
    return (key.includes('escala') || key === 'faltaOpacidade') ? Number(val).toFixed(2) : Math.round(val);
}

function buildUIKeyboard(theme) {
    const keyboard = [];
    for (const [key, meta] of Object.entries(NUMERIC_STEPS)) {
        const val = theme.global[key] !== undefined ? theme.global[key] : DEFAULT_THEME.global[key];
        keyboard.push([
            { text: '➖', callback_data: `ui_dec_${key}` },
            { text: `${meta.short}: ${formatVal(key, val)}`, callback_data: `ui_info_${key}` },
            { text: '➕', callback_data: `ui_inc_${key}` }
        ]);
    }
    keyboard.push([{ text: '🗑️ Fechar', callback_data: 'el_close' }]);
    return { inline_keyboard: keyboard };
}

module.exports = (bot) => {
    bot.command(['setui', 'uimosaico', 'configmosaico'], async (ctx) => {
        try {
            if (!(await isAdmin(ctx.from?.id?.toString()))) return;

            const args = ctx.message.text.split(/\s+/).slice(1);
            const theme = readTheme();

            // MODO MENU: Exibe os botões numéricos e a lista dinâmica de Categorias
            if (args.length === 0) {
                // Busca as categorias diretamente do banco de dados em tempo real
                const dbCategories = await catalogDb.getAllCategories();

                let msg = '🎨 <b>Theme Engine - Mosaico</b>\n\nToque no <b>nome da propriedade</b> para ver o que ela faz. Use ➕ e ➖ para alterar.\n\n';
                msg += 'Para configurar cores, passe o <code>code</code> da categoria que está na lista abaixo:\n<code>/setui [propriedade] [hex] [code]</code>\n\n';
                msg += '<b>Propriedades suportadas:</b>\n';
                msg += '• cor_borda\n• cor_card\n• cor_painel\n• cor_progresso\n\n';

                msg += '<b>Categorias Disponíveis:</b>\n';
                // Percorre as categorias do banco e lista com a formatação limpa
                // Ordena: se cat.is_active for 1 (true), ele fica primeiro (b.is_active - a.is_active)
                dbCategories.sort((a, b) => b.is_active - a.is_active);

                for (const cat of dbCategories) {
                    // Verifica se a categoria está inativa para avisar o administrador
                    const statusIcon = cat.is_active === 1 ? '🔹' : '🔸 <i>(Inativa)</i>';
                    msg += `${statusIcon} ${cat.name}: <code>${cat.code}</code>\n`;
                }


                return await ctx.reply(msg, { parse_mode: 'HTML', reply_markup: buildUIKeyboard(theme) });
            }

            // MODO TEXTO: Processa Cores Hexadecimais
            if (args.length < 2) return ctx.reply('❌ Formato inválido. Ex: /setui cor_borda #FF0000 basico');

            const propInput = args[0].toLowerCase();
            let hexCode = args[1].toUpperCase();

            let rawCategory = args.slice(2).join(' ').toLowerCase().trim();
            const catCode = rawCategory
                ? rawCategory.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\-]/g, '-')
                : 'global';

            const jsonKey = TEXT_PROPS[propInput];
            if (!jsonKey) return ctx.reply(`❌ Propriedade "${propInput}" inválida.`);

            if (!/^#[0-9A-F]{6}$/i.test(hexCode)) return ctx.reply('❌ Código HEX inválido. Use o formato #RRGGBB.');

            if (catCode === 'global') {
                theme.global[jsonKey] = hexCode;
                ctx.reply(`✅ <b>${jsonKey}</b> alterado globalmente para <b>${hexCode}</b>.`, { parse_mode: 'HTML' });
            } else {
                if (!theme.categorias) theme.categorias = {};
                if (!theme.categorias[catCode]) theme.categorias[catCode] = {};
                theme.categorias[catCode][jsonKey] = hexCode;
                ctx.reply(`✅ <b>${jsonKey}</b> da categoria <b>${catCode}</b> alterado para <b>${hexCode}</b>.`, { parse_mode: 'HTML' });
            }

            writeTheme(theme);

        } catch (e) {
            console.error('[SETUI]', e);
        }
    });

    bot.action(/^ui_info_(.+)$/, async (ctx) => {
        try {
            if (!(await isAdmin(ctx.from?.id?.toString()))) return;
            const key = ctx.match[1];
            const meta = NUMERIC_STEPS[key];
            if (meta && meta.desc) {
                await ctx.answerCbQuery(`ℹ️ ${meta.short}\n\n${meta.desc}`, { show_alert: true });
            } else {
                await ctx.answerCbQuery();
            }
        } catch (e) { }
    });

    bot.action(/^ui_(inc|dec)_(.+)$/, async (ctx) => {
        try {
            if (!(await isAdmin(ctx.from?.id?.toString()))) return;

            const action = ctx.match[1];
            const key = ctx.match[2];
            const meta = NUMERIC_STEPS[key];
            if (!meta) return ctx.answerCbQuery('❌ Propriedade inválida.');

            const theme = readTheme();
            let currentVal = theme.global[key] !== undefined ? theme.global[key] : DEFAULT_THEME.global[key];

            const delta = action === 'inc' ? meta.step : -meta.step;
            let nextVal = currentVal + delta;

            nextVal = Math.max(meta.min, Math.min(meta.max, nextVal));
            if (meta.step < 1) nextVal = Math.round(nextVal * 100) / 100;

            theme.global[key] = nextVal;
            writeTheme(theme);

            await ctx.editMessageReplyMarkup(buildUIKeyboard(theme));
            await ctx.answerCbQuery(`${meta.short}: ${formatVal(key, nextVal)}`);
        } catch (e) {
            await ctx.answerCbQuery('Erro ao atualizar.', { show_alert: true }).catch(() => { });
        }
    });
};