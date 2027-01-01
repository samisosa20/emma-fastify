import { FastifyRequest, FastifyReply, FastifyInstance } from "fastify";
import { type User } from "@prisma/client";
import prisma from "packages/shared/settings/prisma.client";
import { invalidateUserSessionCache } from "packages/shared/settings/metadata.cache";

import { formatErrorMessage } from "@lib";
import { UserRepositoryPrismaPostgres } from "packages/user/infrastructure/user.repository";
import { UserUseCase } from "packages/user/application/user.use-case";

import { BadgePrismaRepository } from "packages/badge/infrastructure/badge.repository";
import { BadgeUseCase } from "packages/badge/application/badge.use-case";
import { PeriodUseCase } from "packages/period/application/period.use-case";
import { PeriodPrismaRepository } from "packages/period/infrastructure/period.repository";
import { AccountTypeUseCase } from "packages/account/application/accountType.use-case";
import { AccountTypePrismaRepository } from "packages/account/infrastructure/accountType.repository";
import { GroupCategoryPrismaRepository } from "packages/category/infrastructure/groupCategory.repository";
import { GroupCategoryUseCase } from "packages/category/application/groupCategory.use-case";

type UserBody = Omit<
  User,
  "createdAt" | "updatedAt" | "deletedAt" | "deletedAt" | "role" | "id"
>;

const userRepository = new UserRepositoryPrismaPostgres();
const userUseCase = new UserUseCase(userRepository);

const badgeRepository = new BadgePrismaRepository();
const badgeUseCase = new BadgeUseCase(badgeRepository);

const periodRepository = new PeriodPrismaRepository();
const periodUseCase = new PeriodUseCase(periodRepository);

const accountTypeRepository = new AccountTypePrismaRepository();
const accountTypeUseCase = new AccountTypeUseCase(accountTypeRepository);

const groupCategoryRepository = new GroupCategoryPrismaRepository();
const groupCategoryUseCase = new GroupCategoryUseCase(groupCategoryRepository);

export class AuthController {
  private fastify: FastifyInstance;

  constructor(fastify: FastifyInstance) {
    this.fastify = fastify;
  }

  registerReguralUser = async (
    request: FastifyRequest,
    reply: FastifyReply
  ) => {
    const body = request.body as UserBody;

    try {
      const newUser = await userUseCase.addUser(body);

      if ("statusCode" in newUser) {
        return newUser;
      }

      // Generate JWT token
      const token = this.fastify.jwt.sign(newUser, {
        expiresIn: `${process.env.JWT_EXPIRES_IN}`,
      });

      const { id: _id, ...userWithOutId } = newUser;

      reply.send({ ...userWithOutId, token });
    } catch (error: any) {
      const detail = formatErrorMessage(error);
      reply.status(400).send({
        statusCode: 400,
        message: "User creation failed",
        error: detail,
      });
    }
  };

  // User login
  loginUser = async (request: FastifyRequest, reply: FastifyReply) => {
    const { email, password } = request.body as {
      email: string;
      password: string;
    };

    const login = await userUseCase.login(email, password);

    if ("statusCode" in login) {
      return reply.status(Number(login.statusCode)).send(login);
    }
    const token = this.fastify.jwt.sign(login, {
      expiresIn: `${process.env.JWT_EXPIRES_IN}`,
    });

    // ⚡ Bolt: Parallelize metadata fetching to reduce login latency.
    const [badges, accountsType, periods, groupsCategory] = await Promise.all([
      badgeUseCase.listBadge({ page: 0 }),
      accountTypeUseCase.listAccountType({ page: 0 }),
      periodUseCase.listPeriod({ page: 0 }),
      groupCategoryUseCase.listGroupCategory({ page: 0 }),
    ]);

    const { id: _id, ...data } = login;

    reply.send({
      accountsType: accountsType.content,
      periods: periods.content,
      badges: badges.content,
      groupsCategory: groupsCategory.content,
      data,
      token,
    });
  };

  emailConfirmation = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { token, email } = request.query as {
        token: string;
        email: string;
      };

      const confirmation = await userUseCase.emailConfirmation(email, token);

      if ("statusCode" in confirmation) {
        return reply.status(Number(confirmation.statusCode)).send(confirmation);
      }

      const tokenJwt = this.fastify.jwt.sign(confirmation, {
        expiresIn: `${process.env.JWT_EXPIRES_IN}`,
      });
      const { id: _id, ...userWithOutId } = confirmation;

      reply.send({ ...userWithOutId, token: tokenJwt });

      return confirmation;
    } catch (error: any) {
      const detail = formatErrorMessage(error);
      reply.status(400).send({
        statusCode: 400,
        message: "User confirmation failed",
        error: detail,
      });
    }
  };

  sendEmailConfirmation = async (
    request: FastifyRequest,
    reply: FastifyReply
  ) => {
    const { email } = request.body as { email: string };

    try {
      const confirmation = await userUseCase.sendEmailConfirmation(email);

      if ("statusCode" in confirmation) {
        return reply.status(Number(confirmation.statusCode)).send(confirmation);
      }
    } catch (error) {
      const detail = formatErrorMessage(error);
      reply.status(400).send({
        statusCode: 400,
        message: "Bad request",
        error: detail,
      });
    }
  };

  recoveryPassword = async (request: FastifyRequest, reply: FastifyReply) => {
    const { email } = request.body as { email: string };

    try {
      const confirmation = await userUseCase.recoveryPassword(email);

      if ("statusCode" in confirmation) {
        return reply.status(Number(confirmation.statusCode)).send(confirmation);
      }
    } catch (error) {
      const detail = formatErrorMessage(error);
      reply.status(400).send({
        statusCode: 400,
        message: "Bad request",
        error: detail,
      });
    }
  };

  getProfile = async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = request.user.id;
    const user = await userUseCase.detailUser(userId);

    if (user && "statusCode" in user) {
      return reply.status(Number(user.statusCode)).send(user);
    }

    return user;
  };

  updateBaseBadge = async (request: FastifyRequest, reply: FastifyReply) => {
    const { badgeId } = request.body as { badgeId: string };
    const userId = request.user.id;

    const badge = await prisma.badge.findUnique({
      where: { id: badgeId },
      select: { id: true, code: true, name: true, symbol: true, flag: true },
    });

    if (!badge) {
      return reply.status(404).send({
        statusCode: 404,
        error: "Not Found",
        message: "Badge not found",
      });
    }

    await prisma.user.update({
      where: { id: userId },
      data: { badgeId: badge.id },
    });
    invalidateUserSessionCache(userId);

    return { badgeId: badge.id, badge };
  };
}
