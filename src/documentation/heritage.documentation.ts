import { FastifySchema } from "fastify/types/schema";
import {
  defaultSuccesResponse,
  SchemaDefault,
  paginationParamsDocumentation,
} from "./components/pagination";
import { errorDocumentation } from "./components/error";
import { getBody, getProperties } from "./components/realtions";
import { badgeObjectSchema } from "./badge.documentation";

const heritageObjectSchema: SchemaDefault[] = [
  { name: "id", type: "string", body: false, private: false },
  { name: "name", type: "string", body: ["create", "update"], private: false },
  {
    name: "comercialAmount",
    type: "number",
    body: ["create", "update"],
    private: false,
  },
  {
    name: "legalAmount",
    type: "number",
    body: ["create", "update"],
    private: false,
  },
  {
    name: "badgeId",
    type: "string",
    body: ["create", "update"],
    private: true,
  },
  {
    name: "badge",
    type: "object",
    body: false,
    private: false,
    properties: getProperties(badgeObjectSchema),
  },
  { name: "year", type: "integer", body: ["create", "update"], private: false },
  { name: "createdAt", type: "string", body: false, private: false },
  { name: "updatedAt", type: "string", body: false, private: false },
];

const consolidatedBaseBadgeSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    code: { type: "string" },
    name: { type: "string" },
    symbol: { type: ["string", "null"] },
    flag: { type: ["string", "null"] },
  },
  required: ["id", "code", "name"],
};

const heritageBreakdownItemSchema = {
  type: "object",
  properties: {
    badgeId: { type: "string" },
    code: { type: "string" },
    flag: { type: ["string", "null"] },
    symbol: { type: ["string", "null"] },
    amountOriginal: { type: "number" },
    amountBase: { type: ["number", "null"] },
    fxRateUsed: { type: ["number", "null"] },
    isEstimated: { type: "boolean" },
  },
};

const yearHeritageObjectSchema: SchemaDefault[] = [
  { name: "year", type: "number", body: false, private: false },
  {
    name: "balances",
    type: "array",
    body: false,
    private: false,
    items: {
      type: "object",
      properties: {
        code: { type: "string" },
        flag: { type: "string" },
        symbol: { type: "string" },
        amount: { type: "number" },
      },
    },
  },
  {
    name: "consolidated",
    type: ["object", "null"],
    body: false,
    private: false,
    properties: {
      baseBadge: consolidatedBaseBadgeSchema,
      totalBase: { type: "number" },
      breakdownByBadge: {
        type: "array",
        items: heritageBreakdownItemSchema,
      },
      missingFxBadges: {
        type: "array",
        items: { type: "string" },
      },
      fxAsOfDate: { type: "string" },
      hasEstimatedRates: { type: "boolean" },
    },
  },
];

const heritageResponseSchema = defaultSuccesResponse(heritageObjectSchema);
const yearHeritageSchema = defaultSuccesResponse(yearHeritageObjectSchema);

const detailHeritageSchema = defaultSuccesResponse([
  {
    name: "content",
    type: "array",
    body: false,
    private: false,
    items: heritageResponseSchema,
  },
  {
    name: "balances",
    type: "array",
    body: false,
    private: false,
    items: {
      type: "object",
      properties: {
        code: { type: "string" },
        flag: { type: "string" },
        symbol: { type: "string" },
        amount: { type: "number" },
      },
    },
  },
  {
    name: "investments",
    type: "array",
    body: false,
    private: false,
    items: {
      type: "object",
      properties: {
        code: { type: "string" },
        flag: { type: "string" },
        symbol: { type: "string" },
        amount: { type: "number" },
      },
    },
  },
  {
    name: "consolidated",
    type: ["object", "null"],
    body: false,
    private: false,
    properties: {
      baseBadge: consolidatedBaseBadgeSchema,
      balancesTotalBase: { type: "number" },
      investmentsTotalBase: { type: "number" },
      heritagesComercialTotalBase: { type: "number" },
      heritagesLegalTotalBase: { type: "number" },
      totalNetWorthBase: { type: "number" },
      breakdownByBadge: {
        type: "array",
        items: heritageBreakdownItemSchema,
      },
      missingFxBadges: {
        type: "array",
        items: { type: "string" },
      },
      fxAsOfDate: { type: "string" },
      hasEstimatedRates: { type: "boolean" },
    },
  },
]);

export const createHeritageDocumentation: FastifySchema = {
  description: "Crear un nuevo activo patrimonial",
  tags: ["Heritage"],
  body: getBody(heritageObjectSchema, "create"),
  response: {
    200: heritageResponseSchema,
    ...errorDocumentation,
  },
};

export const listHeritagesDocumentation: FastifySchema = {
  description: "Listar todos los activos patrimoniales con paginación",
  tags: ["Heritage"],
  querystring: {
    type: "object",
    properties: {
      ...paginationParamsDocumentation(),
      year: {
        type: "number",
        description: "Año del activo patrimonial",
      },
    },
  },
  response: {
    200: detailHeritageSchema,
    ...errorDocumentation,
  },
};

export const getHeritageDocumentation: FastifySchema = {
  description: "Obtener detalles de un activo patrimonial por ID",
  tags: ["Heritage"],
  params: {
    type: "object",
    required: ["id"],
    properties: {
      id: { type: "string", description: "ID del Patrimonio" },
    },
  },
  response: {
    200: heritageResponseSchema,
    ...errorDocumentation,
  },
};

export const updateHeritageDocumentation: FastifySchema = {
  description: "Actualizar un activo patrimonial existente por ID",
  tags: ["Heritage"],
  params: {
    type: "object",
    required: ["id"],
    properties: {
      id: { type: "string", description: "ID del Patrimonio" },
    },
  },
  body: getBody(heritageObjectSchema, "update"),
  response: {
    200: heritageResponseSchema,
    ...errorDocumentation,
  },
};

export const deleteHeritageDocumentation: FastifySchema = {
  description: "Eliminar un activo patrimonial por ID",
  tags: ["Heritage"],
  params: {
    type: "object",
    required: ["id"],
    properties: {
      id: { type: "string", description: "ID del Patrimonio" },
    },
  },
  response: {
    200: heritageResponseSchema,
    ...errorDocumentation,
  },
};

export const yearHeritageDocumentation: FastifySchema = {
  description: "Obtener reporte de patrimonio por año",
  tags: ["Heritage"],
  querystring: {
    type: "object",
    properties: {
      year: { type: "number", description: "Año" },
    },
  },
  response: {
    200: {
      type: "array",
      items: yearHeritageSchema,
    },
    ...errorDocumentation,
  },
};
