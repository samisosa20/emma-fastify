import { IUserRepository } from "../domain/interfaces/user.interfaces";
import { User, CreateUser, UserLogin } from "../domain/user";

import prisma from "packages/shared/settings/prisma.client";
import { invalidateUserSessionCache } from "packages/shared/settings/metadata.cache";

import {
  CommonParamsPaginate,
  ErrorMessage,
  handleShowDeleteData,
  hashPassword,
  sendEmailConfirmation,
  sendPasswordRecoveryEmail,
  verifyPassword,
} from "packages/shared";
import { Paginate } from "packages/shared";

export class UserRepositoryPrismaPostgres implements IUserRepository {
  public async addUser(
    user: CreateUser
  ): Promise<Omit<User, "password"> | ErrorMessage> {
    const userExist = await prisma.user.findFirst({
      where: {
        email: user.email,
      },
    });

    if (userExist) {
      return {
        statusCode: 409,
        message: "User already exists",
        error: "User already exists",
      };
    }

    const newUser = await prisma.user.create({
      data: {
        name: user.name,
        email: user.email,
        phone: user.phone,
        phoneCode: user.phoneCode,
        badgeId: user.badgeId,
        password: user.password ? await hashPassword(user.password) : null,
      },
    });

    const { password: _, tokenRecoveryPassword: __, ...userWithoutPassword } = newUser as any;
    return userWithoutPassword;
  }
  public async listUser(
    params: CommonParamsPaginate
  ): Promise<{ content: Omit<User, "password">[]; meta: Paginate }> {
    const { deleted, size, page } = params;
    const [content, meta] = await prisma.user
      .paginate({
        where: {
          OR: handleShowDeleteData(deleted === "1"),
        },
      })
      .withPages({
        limit: size ? Number(size) : 10,
        page: page && page > 0 ? Number(page) : 1,
      });

    return {
      content: content.map((user) => {
        const { password: _, tokenRecoveryPassword: __, ...userWithoutPassword } = user as any;
        return userWithoutPassword;
      }),
      meta,
    };
  }
  public async updateUser(
    id: string,
    user: Omit<CreateUser, "email">
  ): Promise<Omit<User, "password"> | ErrorMessage> {
    try {
      if (user.password) {
        const userExist = await prisma.user.findFirst({
          where: { id },
          select: { password: true },
        });
        if (userExist && user.currentPassword) {
          if (
            !userExist.password ||
            !(await verifyPassword(user.currentPassword, userExist.password))
          ) {
            return {
              statusCode: 400,
              error: "Bad request",
              message: "Invalid password",
            };
          }
          if (user.confirmPassword !== user.password) {
            return {
              statusCode: 400,
              error: "Bad request",
              message: "Password confirm isn't equal",
            };
          }
        }
      }
      const { currentPassword: _currentPassword, confirmPassword: _confirmPassword, ...userWithoutPasswordValid } =
        user;

      const updatedUser = await prisma.user.update({
        where: {
          id,
        },
        data: {
          name: userWithoutPasswordValid.name,
          phone: userWithoutPasswordValid.phone,
          phoneCode: userWithoutPasswordValid.phoneCode,
          badgeId: userWithoutPasswordValid.badgeId,
          ...(user.password && { password: await hashPassword(user.password) }),
        },
      });
      invalidateUserSessionCache(id);

      const { password: _, tokenRecoveryPassword: __, ...userWithoutPassword } = updatedUser as any;
      return userWithoutPassword;
    } catch (error: any) {
      throw Object.assign(new Error("Validation Error"), {
        statusCode: 400,
        error: "Bad Request",
        message: `${error?.code} ${error?.meta?.field_name}`,
      });
    }
  }
  public async detailUser(id: string): Promise<Omit<User, "password"> | null> {
    try {
      const user = await prisma.user.findUnique({
        where: { id },
      });

      if (!user) return null;

      const { password: _, tokenRecoveryPassword: __, ...userWithoutPassword } = user as any;
      return userWithoutPassword;
    } catch (error: any) {
      throw Object.assign(new Error("Validation Error"), {
        statusCode: 400,
        error: "Bad Request",
        message: `${error?.code} ${error?.meta?.field_name}`,
      });
    }
  }
  public async deleteUser(id: string): Promise<Omit<User, "password"> | null> {
    try {
      const deletedUser = await prisma.user.delete({
        where: { id },
      });
      invalidateUserSessionCache(id);

      const { password: _, tokenRecoveryPassword: __, ...userWithoutPassword } = deletedUser as any;
      return userWithoutPassword;
    } catch (error: any) {
      throw Object.assign(new Error("Validation Error"), {
        statusCode: 400,
        error: "Bad Request",
        message: `${error?.code} ${error?.meta?.field_name}`,
      });
    }
  }
  public async login(
    email: string,
    password: string
  ): Promise<UserLogin | ErrorMessage> {
    // ⚡ Bolt: Consolidate user and "Transferencia" category lookup into a single query to reduce database roundtrips.
    const user = await prisma.user.findFirst({
      where: {
        email,
        confirmedEmailAt: {
          not: null,
        },
      },
      select: {
        id: true,
        email: true,
        password: true,
        name: true,
        confirmedEmailAt: true,
        phone: true,
        phoneCode: true,
        badgeId: true,
        Category: {
          where: { name: "Transferencia" },
          select: { id: true },
          take: 1,
        },
      },
    });

    if (
      !user ||
      user.Category.length === 0 ||
      !user.password ||
      !(await verifyPassword(password, user.password))
    ) {
      return {
        statusCode: 401,
        message: "Invalid email or password",
        error: "Unauthorized",
      };
    }

    const { password: _pssd, Category, ...userWithOutPassword } = user;

    return { ...userWithOutPassword, transferId: Category[0].id };
  }

  public async emailConfirmation(
    email: string,
    token: string
  ): Promise<UserLogin | ErrorMessage> {
    // Find the token in the database
    const storedToken = await prisma.emailConfirmationToken.findFirst({
      where: { token, email, expiresAt: { gte: new Date() } },
    });

    if (!storedToken) {
      return {
        statusCode: 400,
        message: "Bad request",
        error: "Invalid or expired token.",
      };
    }

    // Mark the user's email as confirmed
    // ⚡ Bolt: Consolidate user and "Transferencia" category lookup into a single query to reduce database roundtrips.
    const user = await prisma.user.findFirst({
      where: { email },
      select: {
        id: true,
        email: true,
        password: true,
        name: true,
        confirmedEmailAt: true,
        phone: true,
        phoneCode: true,
        badgeId: true,
        Category: {
          where: { name: "Transferencia" },
          select: { id: true },
          take: 1,
        },
      },
    });

    if (!user || user.Category.length === 0) {
      return {
        statusCode: 401,
        message: "Invalid user",
        error: "Unauthorized",
      };
    }

    await prisma.user.updateMany({
      where: { id: user?.id },
      data: { confirmedEmailAt: new Date() },
    });
    if (user?.id) {
      invalidateUserSessionCache(user.id);
    }

    // Delete the token
    await prisma.emailConfirmationToken.delete({
      where: { id: storedToken.id },
    });

    const { password: _pssd, Category, ...userWithOutPassword } = user;

    return { ...userWithOutPassword, transferId: Category[0].id };
  }

  public async sendEmailConfirmation(
    email: string
  ): Promise<{ token: string } | ErrorMessage> {
    // Check if the user exists
    const user = await prisma.user.findFirst({
      where: { email },
    });

    if (!user || user.confirmedEmailAt) {
      return {
        statusCode: 200,
        message: "Confirmation email sent.",
        error: "OK",
      };
    }

    // Generate a secure token
    const token = crypto.randomUUID();

    await prisma.emailConfirmationToken.deleteMany({
      where: {
        email,
      },
    });

    // Save the token in the database (optional: with an expiration date)
    await prisma.emailConfirmationToken.create({
      data: {
        token,
        email,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), // Token expires in 1 hour
      },
    });

    const sent = await sendEmailConfirmation(email, token);

    if (!sent) {
      return {
        statusCode: 500,
        message:
          "No se pudo enviar el correo de confirmación. Verifica la configuración SMTP.",
        error: "Internal Server Error",
      };
    }

    return {
      statusCode: 200,
      message: "Confirmation email sent.",
      error: "OK",
    };
  }

  public async recoveryPassword(email: string): Promise<ErrorMessage> {
    // Check if the user exists
    const user = await prisma.user.findFirst({
      where: { email },
    });

    if (!user) {
      return {
        statusCode: 200,
        message: "Email sent.",
        error: "OK",
      };
    }

    // Generate a secure token
    const token = crypto.randomUUID();

    await prisma.user.update({
      data: {
        tokenRecoveryPassword: token,
      },
      where: {
        id: user.id,
      },
    });

    await sendPasswordRecoveryEmail(email, token);

    return {
      statusCode: 200,
      message: "Email sent.",
      error: "OK",
    };
  }
}
