-- Диалог с ботом школы в MAX (lib/max-bot): лид ведётся в MAX так же, как в Telegram.
-- Колонки nullable, существующие лиды не трогаем. BIGINT: id пользователей и чатов MAX 64-битные.
ALTER TABLE "Lead" ADD COLUMN "maxChatId" BIGINT;
ALTER TABLE "Lead" ADD COLUMN "maxUserId" BIGINT;

-- CreateIndex
CREATE INDEX "Lead_maxChatId_idx" ON "Lead"("maxChatId");
