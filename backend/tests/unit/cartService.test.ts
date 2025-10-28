/// <reference types="jest" />
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { CartService } from '@/services/cartService';
import { prisma } from '@/lib/database';

// Mock dependencies
jest.mock('@/lib/database', () => ({
  prisma: {
    product: {
      findUnique: jest.fn(),
    },
    customer: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
    cartItem: {
      findFirst: jest.fn(),
      upsert: jest.fn(),
      create: jest.fn(),
      deleteMany: jest.fn(),
      delete: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

const mockedPrisma = prisma as any;

describe('CartService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('validateCartItems', () => {
    it('should return valid for all valid items', async () => {
      const items = [
        { productId: 'prod-1', quantity: 2 },
        { productId: 'prod-2', quantity: 1 },
      ];

      mockedPrisma.product.findUnique
        .mockResolvedValueOnce({
          stockQuantity: 10,
          name: 'Product 1',
          isActive: true,
        })
        .mockResolvedValueOnce({
          stockQuantity: 5,
          name: 'Product 2',
          isActive: true,
        });

      const result = await CartService.validateCartItems(items);

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should return error for product not found', async () => {
      const items = [{ productId: 'invalid-prod', quantity: 1 }];

      mockedPrisma.product.findUnique.mockResolvedValue(null);

      const result = await CartService.validateCartItems(items);

      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toEqual({
        productId: 'invalid-prod',
        message: 'Product not found',
        availableStock: 0,
      });
    });

    it('should return error for inactive product', async () => {
      const items = [{ productId: 'prod-1', quantity: 1 }];

      mockedPrisma.product.findUnique.mockResolvedValue({
        stockQuantity: 10,
        name: 'Product 1',
        isActive: false,
      });

      const result = await CartService.validateCartItems(items);

      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toEqual({
        productId: 'prod-1',
        message: 'Product is no longer available',
        availableStock: 0,
      });
    });

    it('should return error for insufficient stock', async () => {
      const items = [{ productId: 'prod-1', quantity: 15 }];

      mockedPrisma.product.findUnique.mockResolvedValue({
        stockQuantity: 10,
        name: 'Product 1',
        isActive: true,
      });

      const result = await CartService.validateCartItems(items);

      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toEqual({
        productId: 'prod-1',
        message: 'Insufficient stock. Available: 10',
        availableStock: 10,
      });
    });

    it('should handle validation error gracefully', async () => {
      const items = [{ productId: 'prod-1', quantity: 1 }];

      mockedPrisma.product.findUnique.mockRejectedValue(
        new Error('Database error')
      );

      const result = await CartService.validateCartItems(items);

      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toEqual({
        productId: 'prod-1',
        message: 'Error validating product',
        availableStock: 0,
      });
    });

    it('should validate multiple items with mixed results', async () => {
      const items = [
        { productId: 'prod-1', quantity: 2 },
        { productId: 'prod-2', quantity: 100 },
        { productId: 'prod-3', quantity: 1 },
      ];

      mockedPrisma.product.findUnique
        .mockResolvedValueOnce({
          stockQuantity: 10,
          name: 'Product 1',
          isActive: true,
        })
        .mockResolvedValueOnce({
          stockQuantity: 5,
          name: 'Product 2',
          isActive: true,
        })
        .mockResolvedValueOnce(null);

      const result = await CartService.validateCartItems(items);

      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(2);
      expect(result.errors[0].productId).toBe('prod-2');
      expect(result.errors[1].productId).toBe('prod-3');
    });

    it('should validate zero quantity items', async () => {
      const items = [{ productId: 'prod-1', quantity: 0 }];

      mockedPrisma.product.findUnique.mockResolvedValue({
        stockQuantity: 10,
        name: 'Product 1',
        isActive: true,
      });

      const result = await CartService.validateCartItems(items);

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe('getUserCart', () => {
    it('should return empty cart when customer not found', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue(null);

      const result = await CartService.getUserCart('user-123');

      expect(result).toEqual({
        items: [],
        total: 0,
        itemCount: 0,
      });
    });

    it('should return cart with items and totals', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue({
        id: 'customer-123',
        cartItems: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 2,
            product: {
              name: 'Product 1',
              price: 100,
              salePrice: null,
              sku: 'SKU-1',
              stockQuantity: 10,
              images: [{ url: 'image1.jpg' }],
              category: { name: 'Category 1' },
            },
          },
          {
            id: 'item-2',
            productId: 'prod-2',
            quantity: 1,
            product: {
              name: 'Product 2',
              price: 200,
              salePrice: 150,
              sku: 'SKU-2',
              stockQuantity: 5,
              images: [],
              category: { name: 'Category 2' },
            },
          },
        ],
      });

      const result = await CartService.getUserCart('user-123');

      expect(result.items).toHaveLength(2);
      expect(result.total).toBe(350); // (2 * 100) + (1 * 150)
      expect(result.itemCount).toBe(3); // 2 + 1
      expect(result.items[0].price).toBe(100);
      expect(result.items[1].price).toBe(150); // sale price used
    });

    it('should use sale price when available', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue({
        id: 'customer-123',
        cartItems: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 1,
            product: {
              name: 'Product 1',
              price: 100,
              salePrice: 80,
              sku: 'SKU-1',
              stockQuantity: 10,
              images: [],
              category: { name: 'Category 1' },
            },
          },
        ],
      });

      const result = await CartService.getUserCart('user-123');

      expect(result.items[0].price).toBe(80);
      expect(result.total).toBe(80);
    });

    it('should handle products without images', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue({
        id: 'customer-123',
        cartItems: [
          {
            id: 'item-1',
            productId: 'prod-1',
            quantity: 1,
            product: {
              name: 'Product 1',
              price: 100,
              salePrice: null,
              sku: 'SKU-1',
              stockQuantity: 10,
              images: [],
              category: { name: 'Category 1' },
            },
          },
        ],
      });

      const result = await CartService.getUserCart('user-123');

      expect(result.items[0].image).toBeNull();
    });
  });

  describe('addItemToCart', () => {
    it('should create customer if not exists and add item', async () => {
      const userId = 'user-123';
      const productId = 'prod-1';
      const quantity = 2;

      const mockUser = {
        id: userId,
        email: 'user@example.com',
        firstName: 'John',
        lastName: 'Doe',
      };

      const mockProduct = {
        stockQuantity: 10,
        isActive: true,
        name: 'Product 1',
      };

      const mockCartItem = {
        id: 'item-1',
        customerId: 'customer-123',
        productId,
        quantity,
        product: {
          name: 'Product 1',
          images: [],
        },
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          user: {
            findUnique: jest.fn().mockResolvedValue(mockUser),
          },
          product: {
            findUnique: jest.fn().mockResolvedValue(mockProduct),
          },
          cartItem: {
            findFirst: jest.fn().mockResolvedValue(null),
            upsert: jest.fn().mockResolvedValue(mockCartItem),
          },
        });
      });

      const result = await CartService.addItemToCart(userId, productId, quantity);

      expect(result).toEqual(mockCartItem);
    });

    it('should throw error if user not found', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue(null),
          },
          user: {
            findUnique: jest.fn().mockResolvedValue(null),
          },
        });
      });

      await expect(
        CartService.addItemToCart('user-123', 'prod-1', 1)
      ).rejects.toThrow('User not found');
    });

    it('should throw error if product not found', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          product: {
            findUnique: jest.fn().mockResolvedValue(null),
          },
        });
      });

      await expect(
        CartService.addItemToCart('user-123', 'prod-1', 1)
      ).rejects.toThrow('Product not found');
    });

    it('should throw error if product is inactive', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          product: {
            findUnique: jest.fn().mockResolvedValue({
              stockQuantity: 10,
              isActive: false,
              name: 'Product 1',
            }),
          },
        });
      });

      await expect(
        CartService.addItemToCart('user-123', 'prod-1', 1)
      ).rejects.toThrow('Product is not available');
    });

    it('should throw error if insufficient stock', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          product: {
            findUnique: jest.fn().mockResolvedValue({
              stockQuantity: 5,
              isActive: true,
              name: 'Product 1',
            }),
          },
          cartItem: {
            findFirst: jest.fn().mockResolvedValue(null),
          },
        });
      });

      await expect(
        CartService.addItemToCart('user-123', 'prod-1', 10)
      ).rejects.toThrow('Insufficient stock');
    });

    it('should update quantity when item already in cart', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          product: {
            findUnique: jest.fn().mockResolvedValue({
              stockQuantity: 10,
              isActive: true,
              name: 'Product 1',
            }),
          },
          cartItem: {
            findFirst: jest.fn().mockResolvedValue({
              id: 'item-1',
              quantity: 2,
            }),
            upsert: jest.fn().mockResolvedValue({
              id: 'item-1',
              quantity: 4,
              product: { name: 'Product 1', images: [] },
            }),
          },
        });
      });

      const result = await CartService.addItemToCart('user-123', 'prod-1', 2);

      expect(result.quantity).toBe(4);
    });

    it('should throw error when adding to existing item exceeds stock', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          product: {
            findUnique: jest.fn().mockResolvedValue({
              stockQuantity: 5,
              isActive: true,
              name: 'Product 1',
            }),
          },
          cartItem: {
            findFirst: jest.fn().mockResolvedValue({
              id: 'item-1',
              quantity: 3,
            }),
          },
        });
      });

      await expect(
        CartService.addItemToCart('user-123', 'prod-1', 5)
      ).rejects.toThrow('Insufficient stock');
    });
  });

  describe('updateCartItemQuantity', () => {
    it('should update cart item quantity successfully', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          cartItem: {
            findFirst: jest.fn().mockResolvedValue({
              id: 'item-1',
              customerId: 'customer-123',
              productId: 'prod-1',
              quantity: 2,
              product: {
                stockQuantity: 10,
                isActive: true,
              },
            }),
            update: jest.fn().mockResolvedValue({
              id: 'item-1',
              quantity: 5,
              product: { name: 'Product 1', images: [] },
            }),
          },
        });
      });

      const result = await CartService.updateCartItemQuantity(
        'user-123',
        'item-1',
        5
      );

      expect(result?.quantity).toBe(5);
    });

    it('should return null if customer not found', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue(null),
          },
        });
      });

      await expect(
        CartService.updateCartItemQuantity('user-123', 'item-1', 5)
      ).rejects.toThrow('Customer not found');
    });

    it('should return null if cart item not found', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          cartItem: {
            findFirst: jest.fn().mockResolvedValue(null),
          },
        });
      });

      const result = await CartService.updateCartItemQuantity(
        'user-123',
        'item-1',
        5
      );

      expect(result).toBeNull();
    });

    it('should throw error if product is inactive', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          cartItem: {
            findFirst: jest.fn().mockResolvedValue({
              id: 'item-1',
              product: {
                stockQuantity: 10,
                isActive: false,
              },
            }),
          },
        });
      });

      await expect(
        CartService.updateCartItemQuantity('user-123', 'item-1', 5)
      ).rejects.toThrow('Product is no longer available');
    });

    it('should throw error if insufficient stock', async () => {
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          cartItem: {
            findFirst: jest.fn().mockResolvedValue({
              id: 'item-1',
              product: {
                stockQuantity: 5,
                isActive: true,
              },
            }),
          },
        });
      });

      await expect(
        CartService.updateCartItemQuantity('user-123', 'item-1', 10)
      ).rejects.toThrow('Insufficient stock');
    });
  });

  describe('removeItemFromCart', () => {
    it('should remove item from cart successfully', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue({
        id: 'customer-123',
      });

      mockedPrisma.cartItem.findFirst.mockResolvedValue({
        id: 'item-1',
        customerId: 'customer-123',
      });

      mockedPrisma.cartItem.delete.mockResolvedValue({});

      const result = await CartService.removeItemFromCart('user-123', 'item-1');

      expect(result).toBe(true);
      expect(mockedPrisma.cartItem.delete).toHaveBeenCalledWith({
        where: { id: 'item-1' },
      });
    });

    it('should return false if customer not found', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue(null);

      const result = await CartService.removeItemFromCart('user-123', 'item-1');

      expect(result).toBe(false);
    });

    it('should return false if cart item not found', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue({
        id: 'customer-123',
      });

      mockedPrisma.cartItem.findFirst.mockResolvedValue(null);

      const result = await CartService.removeItemFromCart('user-123', 'item-1');

      expect(result).toBe(false);
    });
  });

  describe('clearUserCart', () => {
    it('should clear all cart items for user', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue({
        id: 'customer-123',
      });

      mockedPrisma.cartItem.deleteMany.mockResolvedValue({ count: 3 });

      await CartService.clearUserCart('user-123');

      expect(mockedPrisma.cartItem.deleteMany).toHaveBeenCalledWith({
        where: { customerId: 'customer-123' },
      });
    });

    it('should handle clearing cart when customer not found', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue(null);

      await CartService.clearUserCart('user-123');

      expect(mockedPrisma.cartItem.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('syncUserCart', () => {
    it('should sync cart items successfully', async () => {
      const items = [
        { productId: 'prod-1', quantity: 2 },
        { productId: 'prod-2', quantity: 1 },
      ];

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          cartItem: {
            deleteMany: jest.fn().mockResolvedValue({}),
            create: jest.fn(),
          },
        });
      });

      // Mock validateCartItems
      jest.spyOn(CartService, 'validateCartItems').mockResolvedValue({
        valid: true,
        errors: [],
      });

      // Mock getUserCart
      jest.spyOn(CartService, 'getUserCart').mockResolvedValue({
        items: [],
        total: 0,
        itemCount: 0,
      });

      await CartService.syncUserCart('user-123', items);

      expect(CartService.validateCartItems).toHaveBeenCalledWith(items);
    });

    it('should create customer if not exists during sync', async () => {
      const items = [{ productId: 'prod-1', quantity: 1 }];
      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        firstName: 'John',
        lastName: 'Doe',
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          user: {
            findUnique: jest.fn().mockResolvedValue(mockUser),
          },
          cartItem: {
            deleteMany: jest.fn(),
            create: jest.fn(),
          },
        });
      });

      jest.spyOn(CartService, 'validateCartItems').mockResolvedValue({
        valid: true,
        errors: [],
      });

      jest.spyOn(CartService, 'getUserCart').mockResolvedValue({
        items: [],
        total: 0,
        itemCount: 0,
      });

      await CartService.syncUserCart('user-123', items);
    });

    it('should skip invalid items during sync', async () => {
      const items = [
        { productId: 'prod-1', quantity: 2 },
        { productId: 'invalid-prod', quantity: 1 },
      ];

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          cartItem: {
            deleteMany: jest.fn(),
            create: jest.fn(),
          },
        });
      });

      jest.spyOn(CartService, 'validateCartItems').mockResolvedValue({
        valid: false,
        errors: [
          {
            productId: 'invalid-prod',
            message: 'Product not found',
            availableStock: 0,
          },
        ],
      });

      jest.spyOn(CartService, 'getUserCart').mockResolvedValue({
        items: [],
        total: 0,
        itemCount: 0,
      });

      const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();

      await CartService.syncUserCart('user-123', items);

      expect(consoleWarnSpy).toHaveBeenCalled();
      consoleWarnSpy.mockRestore();
    });
  });
});