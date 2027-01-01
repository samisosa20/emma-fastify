import { CommonParamsPaginate, ErrorMessage, Paginate } from "packages/shared";
import {
  Heritage,
  CreateHeritage,
  HeritageReport,
  ParamsHeritage,
} from "../heritage";
import { ReportBalance } from "packages/report/domain/report";
import { HeritageDetailConsolidated } from "../../application/heritage-consolidation.service";

export interface IHeritageRepository {
  addHeritage(data: CreateHeritage): Promise<Heritage | ErrorMessage>;
  listHeritage(
    params: CommonParamsPaginate & ParamsHeritage
  ): Promise<{
    balances: ReportBalance;
    investments: ReportBalance;
    content: Heritage[];
    meta: Paginate;
    consolidated?: HeritageDetailConsolidated | null;
  }>;
  updateHeritage(
    id: string,
    userId: string,
    account: Partial<CreateHeritage>
  ): Promise<Heritage | ErrorMessage>;
  detailHeritage(id: string, userId: string): Promise<Heritage | null>;
  deleteHeritage(id: string, userId: string): Promise<Heritage | null>;
  importHeritages(userId: string): Promise<{
    heritageCount: number;
  }>;
  yearHeritage(params: ParamsHeritage): Promise<HeritageReport[] | null>;
}
