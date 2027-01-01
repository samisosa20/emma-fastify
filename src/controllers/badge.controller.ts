import { FastifyRequest, FastifyReply } from "fastify";

import { formatErrorMessage, isAdmin } from "@lib";

import { BadgeUseCase } from "packages/badge/application/badge.use-case";
import { BadgePrismaRepository } from "packages/badge/infrastructure/badge.repository";
import { CreateBadge } from "packages/badge/domain/badge";
import { invalidateLookupMetadataCache } from "packages/shared/settings/metadata.cache";

type BadgeParams = {
  page: number;
  deleted?: "1" | "0";
  size?: number;
};

const badgeRepository = new BadgePrismaRepository();
const badgeUseCase = new BadgeUseCase(badgeRepository);

export class BadgeController {
  getAllBadges = async (request: FastifyRequest, _reply: FastifyReply) => {
    const params = request.query as BadgeParams;

    return await badgeUseCase.listBadge(params);
  };

  addBadge = async (request: FastifyRequest, reply: FastifyReply) => {
    // Security: Only allow administrators to create new global resources
    if (!isAdmin(request.user)) {
      return reply.status(403).send({
        statusCode: 403,
        error: "Forbidden",
        message: "Only administrators can perform this action.",
      });
    }

    const dataBadge = request.body as CreateBadge;

    try {
      const result = await badgeUseCase.addBadge(dataBadge);
      invalidateLookupMetadataCache();
      return result;
    } catch (error: any) {
      const detail = formatErrorMessage(error);
      return reply.status(400).send({
        statusCode: 400,
        error: "Badge creation failed",
        message: detail,
      });
    }
  };

  updateBadge = async (request: FastifyRequest, reply: FastifyReply) => {
    // Security: Only allow administrators to modify existing global resources
    if (!isAdmin(request.user)) {
      return reply.status(403).send({
        statusCode: 403,
        error: "Forbidden",
        message: "Only administrators can perform this action.",
      });
    }

    const dataBadge = request.body as CreateBadge;
    const { id } = request.params as { id: string };

    try {
      const result = await badgeUseCase.updateBadge(id, dataBadge);
      invalidateLookupMetadataCache();
      return result;
    } catch (error: any) {
      const detail = formatErrorMessage(error);
      return reply.status(400).send({
        statusCode: 400,
        error: "Badge update failed",
        message: detail,
      });
    }
  };

  detailBadge = async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    return badgeUseCase.detailBadge(id);
  };

  deleteBadge = async (request: FastifyRequest, reply: FastifyReply) => {
    // Security: Only allow administrators to delete global resources
    if (!isAdmin(request.user)) {
      return reply.status(403).send({
        statusCode: 403,
        error: "Forbidden",
        message: "Only administrators can perform this action.",
      });
    }

    const { id } = request.params as { id: string };
    const result = await badgeUseCase.deleteBadge(id);
    invalidateLookupMetadataCache();
    return result;
  };

  importBadge = async (request: FastifyRequest, reply: FastifyReply) => {
    // Security: Only allow administrators to perform mass imports of global resources
    if (!isAdmin(request.user)) {
      return reply.status(403).send({
        statusCode: 403,
        error: "Forbidden",
        message: "Only administrators can perform this action.",
      });
    }

    const result = await badgeUseCase.importCurrenciesAsBadges();
    invalidateLookupMetadataCache();
    return result;
  };
}
