import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateProductDto,
  CreateProductVariantDto,
  QueryProductsDto,
  UpdateProductDto,
  UpdateVariantDto,
} from './dto/product.dto';

function toSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAllPublic(query: QueryProductsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const variantFilter: Prisma.ProductVariantWhereInput = {
      isActive: true,
      deletedAt: null,
      ...(query.inStock ? { stock: { gt: 0 } } : {}),
      ...(query.minPriceCents !== undefined || query.maxPriceCents !== undefined
        ? {
            priceCents: {
              ...(query.minPriceCents !== undefined
                ? { gte: query.minPriceCents }
                : {}),
              ...(query.maxPriceCents !== undefined
                ? { lte: query.maxPriceCents }
                : {}),
            },
          }
        : {}),
    };

    const where: Prisma.ProductWhereInput = {
      isActive: true,
      deletedAt: null,
      category: query.category
        ? { slug: query.category, isActive: true, deletedAt: null }
        : { isActive: true, deletedAt: null },
      ...(query.brand
        ? { brand: { equals: query.brand, mode: 'insensitive' } }
        : {}),
      ...(query.inStock ||
      query.minPriceCents !== undefined ||
      query.maxPriceCents !== undefined
        ? { variants: { some: variantFilter } }
        : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
              { brand: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const include = {
      category: { select: { id: true, name: true, slug: true } },
      variants: {
        where: { isActive: true, deletedAt: null },
        orderBy: { priceCents: 'asc' as const },
      },
      images: { orderBy: { sortOrder: 'asc' as const } },
    };

    if (query.sort === 'price_asc' || query.sort === 'price_desc') {
      const allMatching = await this.prisma.product.findMany({
        where,
        include,
      });
      allMatching.sort((a, b) => {
        const priceA = a.variants[0]?.priceCents ?? 0;
        const priceB = b.variants[0]?.priceCents ?? 0;
        return query.sort === 'price_asc' ? priceA - priceB : priceB - priceA;
      });
      return {
        items: allMatching.slice(skip, skip + limit),
        total: allMatching.length,
        page,
        limit,
      };
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include,
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async findBySlugPublic(slug: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        slug,
        isActive: true,
        deletedAt: null,
        category: { isActive: true, deletedAt: null },
      },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        variants: {
          where: { isActive: true, deletedAt: null },
          orderBy: { priceCents: 'asc' },
        },
        images: { orderBy: { sortOrder: 'asc' } },
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    return product;
  }

  async findAllAdmin() {
    return this.prisma.product.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        variants: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
        images: { orderBy: { sortOrder: 'asc' } },
      },
    });
  }

  async create(dto: CreateProductDto) {
    const slug = dto.slug ?? toSlug(dto.name);
    if (!slug) {
      throw new BadRequestException('Invalid product name or slug');
    }

    const category = await this.prisma.category.findFirst({
      where: { id: dto.categoryId, deletedAt: null },
      select: { id: true },
    });
    if (!category) {
      throw new BadRequestException('Category not found');
    }

    const existingSlug = await this.prisma.product.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (existingSlug) {
      throw new ConflictException('Product slug already exists');
    }

    const skus = dto.variants.map((v) => v.sku);
    if (new Set(skus).size !== skus.length) {
      throw new BadRequestException('Duplicate SKUs in request');
    }

    const existingSkus = await this.prisma.productVariant.findMany({
      where: { sku: { in: skus } },
      select: { sku: true },
    });
    if (existingSkus.length > 0) {
      throw new ConflictException(
        `SKU already exists: ${existingSkus.map((s) => s.sku).join(', ')}`,
      );
    }

    return this.prisma.product.create({
      data: {
        name: dto.name,
        slug,
        description: dto.description,
        brand: dto.brand,
        categoryId: dto.categoryId,
        variants: {
          create: dto.variants.map((v) => ({
            sku: v.sku,
            name: v.name,
            attributes: v.attributes ?? Prisma.JsonNull,
            priceCents: v.priceCents,
            stock: v.stock,
          })),
        },
        ...(dto.images?.length
          ? {
              images: {
                create: dto.images.map((img, idx) => ({
                  url: img.url,
                  altText: img.altText,
                  sortOrder: img.sortOrder ?? idx,
                  isPrimary: img.isPrimary ?? idx === 0,
                })),
              },
            }
          : {}),
      },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        variants: true,
        images: true,
      },
    });
  }

  async update(id: string, dto: UpdateProductDto) {
    const existing = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Product not found');
    }

    if (dto.categoryId) {
      const category = await this.prisma.category.findFirst({
        where: { id: dto.categoryId, deletedAt: null },
        select: { id: true },
      });
      if (!category) {
        throw new BadRequestException('Category not found');
      }
    }

    if (dto.slug && dto.slug !== existing.slug) {
      const slugTaken = await this.prisma.product.findUnique({
        where: { slug: dto.slug },
        select: { id: true },
      });
      if (slugTaken) {
        throw new ConflictException('Product slug already exists');
      }
    }

    return this.prisma.product.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.slug !== undefined ? { slug: dto.slug } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description }
          : {}),
        ...(dto.brand !== undefined ? { brand: dto.brand } : {}),
        ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        variants: { where: { deletedAt: null } },
        images: { orderBy: { sortOrder: 'asc' } },
      },
    });
  }

  async addVariant(productId: string, dto: CreateProductVariantDto) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true },
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const existingSku = await this.prisma.productVariant.findUnique({
      where: { sku: dto.sku },
      select: { id: true },
    });
    if (existingSku) {
      throw new ConflictException('SKU already exists');
    }

    return this.prisma.productVariant.create({
      data: {
        productId,
        sku: dto.sku,
        name: dto.name,
        attributes: dto.attributes ?? Prisma.JsonNull,
        priceCents: dto.priceCents,
        stock: dto.stock,
      },
    });
  }

  async updateVariant(variantId: string, dto: UpdateVariantDto) {
    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, deletedAt: null },
      select: { id: true },
    });
    if (!variant) {
      throw new NotFoundException('Variant not found');
    }

    return this.prisma.productVariant.update({
      where: { id: variantId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.attributes !== undefined
          ? { attributes: dto.attributes }
          : {}),
        ...(dto.priceCents !== undefined ? { priceCents: dto.priceCents } : {}),
        ...(dto.stock !== undefined ? { stock: dto.stock } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
  }

  async softDelete(id: string): Promise<{ message: string }> {
    const existing = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Product not found');
    }

    await this.prisma.product.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    return { message: 'Product archived' };
  }
}
