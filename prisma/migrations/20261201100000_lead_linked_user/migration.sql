-- Лид бота связывается с учёткой портала (deep link u-<userId>-<sig>): при оплате лид без email
-- сводится с заказом по userId. Колонка nullable, данные существующих лидов не трогаем.
ALTER TABLE "Lead" ADD COLUMN "linkedUserId" TEXT;

-- CreateIndex
CREATE INDEX "Lead_linkedUserId_idx" ON "Lead"("linkedUserId");
