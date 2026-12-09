/**
 * PUT /v1/catalog/stock
 *
 * How many of each product, or each version, a branch has, sent from the
 * shop's own stock system by its own product codes
 * (`rpc_catalogue_stock_set_api`): up to 500 counts a call, all or nothing.
 * on_hand null stops counting a product. The business's selling branch's
 * count is what customers can buy: at 0 the product shows as sold out, and an
 * order takes from it. A branch key sends its own branch's counts; a key for
 * the whole business names the branch when it has more than one. One token
 * per call.
 */
import { CATALOGUE_FUNCTIONS, CatalogueStockSet, STOCK_LIMIT } from '@/lib/catalogue';
import { catalogueSync } from '@/lib/catalogue-sync';
import { withErrorEnvelope } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STOCK_HELP = `Send stock: a list of 1 to ${STOCK_LIMIT} counts, each with your product code, on_hand (a whole number from 0, or null to stop counting) and branch_id when your business has more than one branch.`;

export const PUT = withErrorEnvelope(async (request: Request) =>
  catalogueSync(request, {
    fn: CATALOGUE_FUNCTIONS.stock,
    schema: CatalogueStockSet,
    list: 'stock',
    help: STOCK_HELP,
    allowed: 'code, on_hand and branch_id',
  }),
);
