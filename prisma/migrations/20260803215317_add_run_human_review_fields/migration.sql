-- AlterTable
ALTER TABLE "Run" ADD COLUMN     "pausedState" JSONB,
ADD COLUMN     "pendingReviewInput" TEXT,
ADD COLUMN     "pendingReviewNodeId" TEXT;
