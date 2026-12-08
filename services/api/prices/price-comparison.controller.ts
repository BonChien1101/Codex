import { BadRequestException, Controller, Get, Header, Param, Query } from '@nestjs/common';

import { PriceComparisonService } from './price-comparison.service';

@Controller('price-comparison')
export class PriceComparisonController {
  constructor(private readonly prices: PriceComparisonService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  search(@Query('q') query: unknown) {
    if (query !== undefined && (typeof query !== 'string' || query.length > 120)) {
      throw new BadRequestException('Từ khóa phải có tối đa 120 ký tự.');
    }
    return this.prices.search(query ?? '');
  }

  @Get(':productId/:packageId')
  @Header('Cache-Control', 'no-store')
  compare(@Param('productId') productId: string, @Param('packageId') packageId: string) {
    return this.prices.compare(productId, packageId);
  }
}
