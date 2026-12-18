'use strict';

const { Markup } = require('telegraf');
const { getAllSeasonsAdmin } = require('../db/seasonDb');

module.exports = (bot) => {
  // TELA 1: Ponto de entrada do comando
  bot.command('configelemental', async (ctx) => {
    try {
      // 1. Validação de segurança: garanta que apenas admins acessem
      // if (!ctx.state.isAdmin) return; 

      const seasons = await getAllSeasonsAdmin();

      if (!seasons || seasons.length === 0) {
        return ctx.reply('Nenhuma temporada configurada no banco de dados.');
      }

      // 2. Construção dinâmica dos botões
      const buttons = seasons.map(season => {
        const statusIcon = season.is_current ? '🟢' : '⚫';
        // Payload limpo: action_name:season_id
        return [Markup.button.callback(`${statusIcon} ${season.name}`, `cfg_season_menu:${season.id_season}`)];
      });

      buttons.push([Markup.button.callback('❌ Fechar', 'cfg_fechar_painel')]);

      const messageText = '⚙️ *Gestor de Temporadas e Cofre*\n\nSelecione a Temporada que deseja configurar:';

      // 3. Envio da mensagem com teclado inline
      await ctx.replyWithMarkdown(messageText, Markup.inlineKeyboard(buttons));

    } catch (error) {
      console.error('[ERRO] configelemental (TELA 1):', error);
      ctx.reply('Ocorreu um erro ao carregar o painel de temporadas.');
    }
  });

  // Action global para fechar o painel e limpar a tela do admin
  bot.action('cfg_fechar_painel', async (ctx) => {
    try {
      await ctx.deleteMessage();
    } catch (error) {
      console.error('Erro ao fechar painel:', error);
    }
  });
};