import { FastifyRequest, FastifyReply } from "fastify";

import { formatErrorMessage } from "@lib";

import { HeritageUseCase } from "packages/heritage/application/heritage.use-case";
import { HeritagePrismaRepository } from "packages/heritage/infrastructure/heritage.repository";
import { CreateHeritage } from "packages/heritage/domain/heritage";

type HeritageParams = {
  page: number;
  deleted?: "1" | "0";
  size?: number;
  // Agrega aquí otros parámetros de consulta específicos para Heritage si son necesarios
};

const heritageRepository = new HeritagePrismaRepository();
const heritageUseCase = new HeritageUseCase(heritageRepository);

export class HeritageController {
  getAllHeritages = async (request: FastifyRequest, _reply: FastifyReply) => {
    const params = request.query as HeritageParams;
    // Asumiendo que el use case tiene un método listHeritage o similar
    return await heritageUseCase.listHeritage({
      ...params,
      userId: request.user.id,
    });
  };

  addHeritage = async (request: FastifyRequest, reply: FastifyReply) => {
    const dataHeritage = request.body as CreateHeritage;

    try {
      return heritageUseCase.addHeritage({
        ...dataHeritage,
        userId: request.user.id,
      });
    } catch (error: any) {
      const detail = formatErrorMessage(error);
      return reply.status(400).send({
        statusCode: 400,
        error: "Heritage creation failed",
        message: detail,
      });
    }
  };

  updateHeritage = async (request: FastifyRequest, reply: FastifyReply) => {
    const dataHeritage = request.body as Partial<CreateHeritage>; // Usar Partial para actualizaciones
    const { id } = request.params as { id: string };
    const userId = request.user.id;

    try {
      return heritageUseCase.updateHeritage(id, userId, dataHeritage);
    } catch (error: any) {
      const detail = formatErrorMessage(error);
      return reply.status(400).send({
        statusCode: 400,
        error: "Heritage update failed",
        message: detail,
      });
    }
  };

  detailHeritage = async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const userId = request.user.id;
    return heritageUseCase.detailHeritage(id, userId);
  };

  deleteHeritage = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const userId = request.user.id;
    // Asumiendo que el use case tiene un método deleteHeritage o similar
    const result = await heritageUseCase.deleteHeritage(id, userId);
    if (result === null) {
      // Manejar caso donde no se encuentra el patrimonio para eliminar
      return reply.status(404).send({ message: "Heritage not found" });
    }
    return result;
  };

  importHeritages = async (request: FastifyRequest, _reply: FastifyReply) => {
    const userId = request.user.id;
    return heritageUseCase.importHeritages(userId);
  };
  yearHeritage = async (request: FastifyRequest, _reply: FastifyReply) => {
    const userId = request.user.id;
    const { year } = request.query as { year: number };

    return heritageUseCase.yearHeritage({
      year,
      userId,
    });
  };
}
