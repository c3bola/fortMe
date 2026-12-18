'use strict';

const { Markup } = require('telegraf');
const { getSeasonById, getAllSeasonsAdmin } = require('../db/seasonDb');
const { getAllSpritesAdmin } = require('../db/catalog/spriteDb');

module.exports = (bot) => {
    // TELA 2: Intercepta o clique em uma temporada específica
    bot.action(/^cfg_season_menu:(\d+)$/, async (ctx) => {
        try {
            const seasonId = ctx.match[1];
            const season = await getSeasonById(seasonId);

            if (!season) {
                return ctx.answerCbQuery('Temporada não encontrada no banco!', { show_alert: true });
            }

            // Tira o ícone de "carregando" do botão no Telegram
            await ctx.answerCbQuery();

            // Constrói os botões repassando o seasonId para as próximas telas
            // (Botão de Categorias Removido)
            const buttons = [
                [Markup.button.callback('👾 Elementais da Temp', `cfg_season_sprites:${seasonId}`)],
                [Markup.button.callback('⬅️ Voltar para Temporadas', 'cfg_voltar_tela1')]
            ];

            const messageText = `⚙️ *Gestor de Temporadas e Cofre*\n\nVocê selecionou: *${season.name}*\n\nO que deseja gerenciar nesta temporada?`;

            // Atualiza a mensagem existente (Padrão SPA)
            await ctx.editMessageText(messageText, {
                parse_mode: 'Markdown',
                reply_markup: {
                    inline_keyboard: buttons
                }
            });

        } catch (error) {
            console.error('[ERRO] configElemental_temporada (TELA 2):', error);
            ctx.answerCbQuery('Erro ao carregar o menu da temporada.', { show_alert: true });
        }
    });

    // Ação de Voltar: Reconstrói a TELA 1 na mesma mensagem
    bot.action('cfg_voltar_tela1', async (ctx) => {
        try {
            const seasons = await getAllSeasonsAdmin();
            await ctx.answerCbQuery();

            if (!seasons || seasons.length === 0) {
                return ctx.editMessageText('Nenhuma temporada configurada.');
            }

            const buttons = seasons.map(season => {
                const statusIcon = season.is_current ? '🟢' : '⚫';
                return [Markup.button.callback(`${statusIcon} ${season.name}`, `cfg_season_menu:${season.id_season}`)];
            });
            buttons.push([Markup.button.callback('❌ Fechar', 'cfg_fechar_painel')]);

            const messageText = '⚙️ *Gestor de Temporadas e Cofre*\n\nSelecione a Temporada que deseja configurar:';

            await ctx.editMessageText(messageText, {
                parse_mode: 'Markdown',
                reply_markup: { inline_keyboard: buttons }
            });

        } catch (error) {
            console.error('[ERRO] Voltar TELA 1:', error);
            ctx.answerCbQuery('Erro ao voltar.', { show_alert: true });
        }
    });

    // TELA 3: Lista de Personagens Base (Sprites) em 2 colunas
    bot.action(/^cfg_season_sprites:(\d+)$/, async (ctx) => {
        try {
            const seasonId = ctx.match[1];
            await ctx.answerCbQuery();

            const sprites = await getAllSpritesAdmin();

            if (!sprites || sprites.length === 0) {
                return ctx.answerCbQuery('Nenhum elemental base encontrado.', { show_alert: true });
            }

            const buttons = [];

            // Constrói o layout otimizado em 2 colunas
            for (let i = 0; i < sprites.length; i += 2) {
                const row = [];
                const sprite1 = sprites[i];
                // Payload trafega SeasonID e SpriteID: cfg_view_sprite:SEASON:SPRITE
                row.push(Markup.button.callback(`👾 ${sprite1.name}`, `cfg_view_sprite:${seasonId}:${sprite1.id_elemental_sprite}`));

                if (i + 1 < sprites.length) {
                    const sprite2 = sprites[i + 1];
                    row.push(Markup.button.callback(`👾 ${sprite2.name}`, `cfg_view_sprite:${seasonId}:${sprite2.id_elemental_sprite}`));
                }
                buttons.push(row);
            }

            // Botão de voltar para a TELA 2, reutilizando o state no callback
            buttons.push([Markup.button.callback('⬅️ Voltar para Menu', `cfg_season_menu:${seasonId}`)]);

            const messageText = '👾 *Seleção de Elementais*\n\nEscolha um personagem para gerir as suas variantes ativas e o cofre nesta temporada:';

            // Verifica se a mensagem atual tem uma foto (veio da TELA 4) ou se é texto (veio da TELA 2)
            if (ctx.callbackQuery.message.photo) {
                await ctx.deleteMessage();
                await ctx.reply(messageText, {
                    parse_mode: 'Markdown',
                    reply_markup: { inline_keyboard: buttons }
                });
            } else {
                await ctx.editMessageText(messageText, {
                    parse_mode: 'Markdown',
                    reply_markup: { inline_keyboard: buttons }
                });
            }

        } catch (error) {
            console.error('[ERRO] configElemental_temporada (TELA 3):', error);
            ctx.answerCbQuery('Ocorreu um erro ao listar os elementais.', { show_alert: true });
        }
    });
};