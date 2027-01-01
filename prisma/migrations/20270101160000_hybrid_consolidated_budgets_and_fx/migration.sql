-- Additive expand migration for hybrid consolidated budgets, movement FX snapshots, and FxRate table

-- Alter Budget table (keep badgeId intact)
ALTER TABLE `Budget`
  ADD COLUMN `isConsolidated` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `baseBadgeId` VARCHAR(191) NULL,
  ADD COLUMN `amountBase` DECIMAL(15, 2) NULL,
  ADD COLUMN `fxRateUsed` DECIMAL(18, 8) NULL,
  ADD COLUMN `fxRateAt` DATETIME(3) NULL;

-- Alter Movement table (keep trm intact)
ALTER TABLE `Movement`
  ADD COLUMN `baseBadgeId` VARCHAR(191) NULL,
  ADD COLUMN `amountBase` DECIMAL(15, 2) NULL,
  ADD COLUMN `fxRateUsed` DECIMAL(18, 8) NULL,
  ADD COLUMN `fxRateAt` DATETIME(3) NULL;

-- Create FxRate table
CREATE TABLE `FxRate` (
  `id` VARCHAR(191) NOT NULL,
  `fromBadgeId` VARCHAR(191) NOT NULL,
  `toBadgeId` VARCHAR(191) NOT NULL,
  `rate` DECIMAL(18, 8) NOT NULL,
  `effectiveAt` DATE NOT NULL,
  `source` VARCHAR(50) NOT NULL DEFAULT 'api',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,

  PRIMARY KEY (`id`),
  UNIQUE INDEX `FxRate_from_to_date_key`(`fromBadgeId`, `toBadgeId`, `effectiveAt`),
  INDEX `FxRate_pair_idx`(`fromBadgeId`, `toBadgeId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Add indexes and unique constraint on Budget
CREATE INDEX `Budget_baseBadgeId_fkey` ON `Budget`(`baseBadgeId`);
CREATE INDEX `Budget_userId_year_isConsolidated_idx` ON `Budget`(`userId`, `year`, `isConsolidated`);
CREATE UNIQUE INDEX `Budget_user_cat_period_year_badge_key` ON `Budget`(`userId`, `categoryId`, `periodId`, `year`, `badgeId`);

-- Add index on Movement
CREATE INDEX `Movement_baseBadgeId_fkey` ON `Movement`(`baseBadgeId`);

-- Add foreign keys
ALTER TABLE `Budget`
  ADD CONSTRAINT `Budget_baseBadgeId_fkey` FOREIGN KEY (`baseBadgeId`) REFERENCES `Badge`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `Movement`
  ADD CONSTRAINT `Movement_baseBadgeId_fkey` FOREIGN KEY (`baseBadgeId`) REFERENCES `Badge`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `FxRate`
  ADD CONSTRAINT `FxRate_fromBadgeId_fkey` FOREIGN KEY (`fromBadgeId`) REFERENCES `Badge`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `FxRate_toBadgeId_fkey` FOREIGN KEY (`toBadgeId`) REFERENCES `Badge`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
