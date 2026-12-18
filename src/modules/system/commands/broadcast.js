const {
  isAdmin,
  getBroadcastGroups,
  saveBroadcastHistory
} = require('../../../utils/databaseUtilsMySQL');

module.exports = (bot) => {
  bot.command('broadcast', async (ctx) => {
    try {
      const userId = ctx.from.id;
      
      const adminStatus = await isAdmin(userId);
      if (!adminStatus) {
        return ctx.reply('❌ Este comando é apenas para administradores!');
      }
      
      const repliedMsg = ctx.message.reply_to_message;
      const messageText = ctx.message.text.split(' ').slice(1).join(' ');

      if (!repliedMsg && (!messageText || messageText.trim() === '')) {
        return ctx.reply('📢 Use /broadcast [texto] ou responda uma mensagem para clonar.', { parse_mode: 'HTML' });
      }
      
      // Buscar todos os grupos ativos
      const groups = await getBroadcastGroups();
      
      if (groups.length === 0) {
        return ctx.reply('❌ Nenhum grupo ativo encontrado para broadcast!');
      }
      
      await ctx.reply(`⏳ Processando broadcast para <b>${groups.length}</b> grupos...`, { parse_mode: 'HTML' });
      
      let successCount = 0;
      let failureCount = 0;
      
      // Loop de envio
      for (const group of groups) {
        try {
          if (repliedMsg) {
            // Método nativo do Telegram: Clona QUALQUER tipo de mensagem com perfeição 1:1
            await bot.telegram.copyMessage(
              group.group_id,       // Chat de destino
              ctx.chat.id,          // Chat de origem (onde você mandou o comando)
              repliedMsg.message_id // O ID da mensagem que você respondeu
            );
          } else {
            // Envio de texto puro (quando não houve resposta de mensagem, apenas texto no comando)
            await bot.telegram.sendMessage(
              group.group_id,
              `📢 <b>MENSAGEM DO ADMINISTRADOR</b>\n\n${messageText}`,
              { parse_mode: 'HTML' }
            );
          }
          
          successCount++;
          // Delay de segurança para evitar o erro "Too Many Requests" (Rate Limit do Telegram)
          await new Promise(resolve => setTimeout(resolve, 200));
        } catch (error) {
          console.error(`[BROADCAST] Erro ao enviar para grupo ${group.group_id}:`, error.message);
          failureCount++;
        }
      }
      
      await ctx.reply(`✅ Broadcast concluído!\nSucesso: ${successCount}\nFalhas: ${failureCount}`);
      
    } catch (error) {
      console.error('[BROADCAST ERROR]', error);
      ctx.reply('❌ Erro crítico ao processar o broadcast!');
    }
  });
};