/// <reference types="jest" />
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { OrderService } from '@/services/orderService';
import { prisma } from '@/lib/database';
import { RealtimeService } from '@/services/realtimeService';
import { CacheService } from '@/services/cacheService';

// Mock dependencies
jest.mock('@/lib/database', () => ({
  prisma: {
    order: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      aggregate: jest.fn(),
    },
    customer: {
      create: jest.fn(),
      findUnique: jest.fn(),
    },
    address: {
      create: jest.fn(),
    },
    orderItem: {
      create: jest.fn(),
    },
    product: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    inventoryLog: {
      create: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

jest.mock('@/services/realtimeService', () => ({
  RealtimeService: {
    notifyOrderUpdate: jest.fn(),
  },
}));

jest.mock('@/services/cacheService', () => ({
  CacheService: {
    invalidateOrderCache: jest.fn(),
  },
}));

jest.mock('@/utils/logger', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const mockedPrisma = prisma as any;
const mockedRealtimeService = RealtimeService as any;
const mockedCacheService = CacheService as any;

describe('OrderService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('createGuestOrder', () => {
    it('should create a guest order successfully', async () => {
      const orderData = {
        items: [
          { productId: 'prod-1', quantity: 2, unitPrice: 100 },
          { productId: 'prod-2', quantity: 1, unitPrice: 150 },
        ],
        shippingAddress: {
          street: '123 Main St',
          city: 'Algiers',
          postalCode: '16000',
          country: 'Algeria',
        },
        customerInfo: {
          firstName: 'John',
          lastName: 'Doe',
          email: 'john@example.com',
          phone: '+213555123456',
        },
        paymentMethod: 'CASH_ON_DELIVERY',
        subtotal: 350,
        shippingAmount: 500,
        totalAmount: 850,
        currency: 'DZD',
      };

      const mockOrder = {
        id: 'order-123',
        orderNumber: 'MJ123456789',
        customerId: 'customer-123',
        status: 'PENDING',
        totalAmount: orderData.totalAmount,
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            create: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          address: {
            create: jest.fn().mockResolvedValue({ id: 'address-123' }),
          },
          order: {
            create: jest.fn().mockResolvedValue(mockOrder),
          },
          orderItem: {
            create: jest.fn(),
          },
          product: {
            findUnique: jest.fn().mockResolvedValue({ stockQuantity: 100 }),
            update: jest.fn(),
          },
          inventoryLog: {
            create: jest.fn(),
          },
        });
      });

      const result = await OrderService.createGuestOrder(orderData);

      expect(result).toEqual(mockOrder);
    });

    it('should generate unique order number', async () => {
      const orderData = {
        items: [{ productId: 'prod-1', quantity: 1, unitPrice: 100 }],
        shippingAddress: {
          street: '123 Main St',
          city: 'Algiers',
          postalCode: '16000',
          country: 'Algeria',
        },
        customerInfo: {
          firstName: 'John',
          lastName: 'Doe',
          email: 'john@example.com',
          phone: '+213555123456',
        },
        paymentMethod: 'CASH_ON_DELIVERY',
        subtotal: 100,
        shippingAmount: 500,
        totalAmount: 600,
        currency: 'DZD',
      };

      let orderNumber: string | null = null;

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            create: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          address: {
            create: jest.fn().mockResolvedValue({ id: 'address-123' }),
          },
          order: {
            create: jest.fn().mockImplementation((data: any) => {
              orderNumber = data.data.orderNumber;
              return { ...data.data, id: 'order-123' };
            }),
          },
          orderItem: {
            create: jest.fn(),
          },
          product: {
            findUnique: jest.fn().mockResolvedValue({ stockQuantity: 100 }),
            update: jest.fn(),
          },
          inventoryLog: {
            create: jest.fn(),
          },
        });
      });

      await OrderService.createGuestOrder(orderData);

      expect(orderNumber).toMatch(/^MJ\d{11}$/);
    });

    it('should create order items for all products', async () => {
      const orderData = {
        items: [
          { productId: 'prod-1', quantity: 2, unitPrice: 100 },
          { productId: 'prod-2', quantity: 3, unitPrice: 50 },
        ],
        shippingAddress: {
          street: '123 Main St',
          city: 'Algiers',
          postalCode: '16000',
          country: 'Algeria',
        },
        customerInfo: {
          firstName: 'John',
          lastName: 'Doe',
          email: 'john@example.com',
          phone: '+213555123456',
        },
        paymentMethod: 'CASH_ON_DELIVERY',
        subtotal: 350,
        shippingAmount: 500,
        totalAmount: 850,
        currency: 'DZD',
      };

      const createOrderItem = jest.fn();

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            create: jest.fn().mockResolvedValue({ id: 'customer-123' }),
          },
          address: {
            create: jest.fn().mockResolvedValue({ id: 'address-123' }),
          },
          order: {
            create: jest.fn().mockResolvedValue({ id: 'order-123' }),
          },
          orderItem: {
            create: createOrderItem,
          },
          product: {
            findUnique: jest.fn().mockResolvedValue({ stockQuantity: 100 }),
            update: jest.fn(),
          },
          inventoryLog: {
            create: jest.fn(),
          },
        });
      });

      await OrderService.createGuestOrder(orderData);

      expect(createOrderItem).toHaveBeenCalledTimes(2);
    });
  });

  describe('getOrderById', () => {
    it('should return order with all details', async () => {
      const orderId = 'order-123';

      const mockOrder = {
        id: orderId,
        orderNumber: 'MJ123456789',
        status: 'PENDING',
        customer: {
          user: {
            firstName: 'John',
            lastName: 'Doe',
            email: 'john@example.com',
          },
        },
        shippingAddress: {
          street: '123 Main St',
          city: 'Algiers',
        },
        items: [
          {
            productId: 'prod-1',
            quantity: 2,
            product: {
              name: 'Product 1',
              sku: 'SKU-001',
            },
          },
        ],
        payments: [],
      };

      mockedPrisma.order.findFirst.mockResolvedValue(mockOrder);

      const result = await OrderService.getOrderById(orderId);

      expect(result).toEqual(mockOrder);
    });

    it('should filter by customerId when provided', async () => {
      const orderId = 'order-123';
      const customerId = 'customer-123';

      mockedPrisma.order.findFirst.mockResolvedValue(null);

      await OrderService.getOrderById(orderId, customerId);

      expect(mockedPrisma.order.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: orderId,
            customerId,
          },
        })
      );
    });

    it('should return null for non-existent order', async () => {
      mockedPrisma.order.findFirst.mockResolvedValue(null);

      const result = await OrderService.getOrderById('non-existent');

      expect(result).toBeNull();
    });
  });

  describe('getOrders', () => {
    it('should return paginated orders with filters', async () => {
      const filters = { status: 'PENDING' as const };
      const pagination = { page: 1, limit: 10 };
      const sort = { field: 'orderDate', order: 'desc' as const };

      const mockOrders = [
        {
          id: 'order-1',
          orderNumber: 'MJ001',
          status: 'PENDING',
        },
        {
          id: 'order-2',
          orderNumber: 'MJ002',
          status: 'PENDING',
        },
      ];

      mockedPrisma.order.findMany.mockResolvedValue(mockOrders);
      mockedPrisma.order.count.mockResolvedValue(2);

      const result = await OrderService.getOrders(filters, pagination, sort);

      expect(result.orders).toEqual(mockOrders);
      expect(result.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 2,
        totalPages: 1,
        hasNext: false,
        hasPrev: false,
      });
    });

    it('should filter by customer ID', async () => {
      const filters = { customerId: 'customer-123' };
      const pagination = { page: 1, limit: 10 };
      const sort = { field: 'orderDate', order: 'desc' as const };

      mockedPrisma.order.findMany.mockResolvedValue([]);
      mockedPrisma.order.count.mockResolvedValue(0);

      await OrderService.getOrders(filters, pagination, sort);

      expect(mockedPrisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            customerId: 'customer-123',
          }),
        })
      );
    });

    it('should filter by date range', async () => {
      const dateFrom = new Date('2025-01-01');
      const dateTo = new Date('2025-01-31');
      const filters = { dateFrom, dateTo };
      const pagination = { page: 1, limit: 10 };
      const sort = { field: 'orderDate', order: 'desc' as const };

      mockedPrisma.order.findMany.mockResolvedValue([]);
      mockedPrisma.order.count.mockResolvedValue(0);

      await OrderService.getOrders(filters, pagination, sort);

      expect(mockedPrisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            orderDate: {
              gte: dateFrom,
              lte: dateTo,
            },
          }),
        })
      );
    });

    it('should search orders by order number or customer info', async () => {
      const filters = { search: 'MJ123' };
      const pagination = { page: 1, limit: 10 };
      const sort = { field: 'orderDate', order: 'desc' as const };

      mockedPrisma.order.findMany.mockResolvedValue([]);
      mockedPrisma.order.count.mockResolvedValue(0);

      await OrderService.getOrders(filters, pagination, sort);

      expect(mockedPrisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.any(Array),
          }),
        })
      );
    });
  });

  describe('updateOrderStatus', () => {
    it('should update order status', async () => {
      const orderId = 'order-123';
      const newStatus = 'CONFIRMED' as const;

      const mockOrder = {
        id: orderId,
        status: newStatus,
        customerId: 'customer-123',
      };

      mockedPrisma.order.update.mockResolvedValue(mockOrder);

      const result = await OrderService.updateOrderStatus(orderId, newStatus);

      expect(result.status).toBe(newStatus);
      expect(mockedCacheService.invalidateOrderCache).toHaveBeenCalled();
      expect(mockedRealtimeService.notifyOrderUpdate).toHaveBeenCalled();
    });

    it('should set shippedAt when status is SHIPPED', async () => {
      const orderId = 'order-123';
      const newStatus = 'SHIPPED' as const;

      mockedPrisma.order.update.mockResolvedValue({
        id: orderId,
        status: newStatus,
        shippedAt: expect.any(Date),
      });

      await OrderService.updateOrderStatus(orderId, newStatus);

      expect(mockedPrisma.order.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: newStatus,
            shippedAt: expect.any(Date),
          }),
        })
      );
    });

    it('should set deliveredAt when status is DELIVERED', async () => {
      const orderId = 'order-123';
      const newStatus = 'DELIVERED' as const;

      mockedPrisma.order.update.mockResolvedValue({
        id: orderId,
        status: newStatus,
        deliveredAt: expect.any(Date),
      });

      await OrderService.updateOrderStatus(orderId, newStatus);

      expect(mockedPrisma.order.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: newStatus,
            deliveredAt: expect.any(Date),
          }),
        })
      );
    });

    it('should add notes when provided', async () => {
      const orderId = 'order-123';
      const newStatus = 'PROCESSING' as const;
      const notes = 'Preparing shipment';

      mockedPrisma.order.update.mockResolvedValue({
        id: orderId,
        status: newStatus,
        notes,
      });

      await OrderService.updateOrderStatus(orderId, newStatus, notes);

      expect(mockedPrisma.order.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            notes,
          }),
        })
      );
    });
  });

  describe('cancelOrder', () => {
    it('should cancel order and restore inventory', async () => {
      const orderId = 'order-123';
      const reason = 'Customer requested cancellation';

      const mockOrder = {
        id: orderId,
        orderNumber: 'MJ123456789',
        status: 'PENDING',
        customerId: 'customer-123',
        items: [
          { productId: 'prod-1', quantity: 2 },
          { productId: 'prod-2', quantity: 1 },
        ],
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          order: {
            findFirst: jest.fn().mockResolvedValue(mockOrder),
            update: jest.fn().mockResolvedValue({
              ...mockOrder,
              status: 'CANCELLED',
            }),
          },
          product: {
            findUnique: jest.fn().mockResolvedValue({ stockQuantity: 10 }),
            update: jest.fn(),
          },
          inventoryLog: {
            create: jest.fn(),
          },
        });
      });

      const result = await OrderService.cancelOrder(orderId, reason);

      expect(result.status).toBe('CANCELLED');
      expect(mockedCacheService.invalidateOrderCache).toHaveBeenCalled();
      expect(mockedRealtimeService.notifyOrderUpdate).toHaveBeenCalled();
    });

    it('should throw error if order cannot be cancelled', async () => {
      const orderId = 'order-123';

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          order: {
            findFirst: jest.fn().mockResolvedValue(null),
          },
        });
      });

      await expect(OrderService.cancelOrder(orderId)).rejects.toThrow(
        'Order not found or cannot be cancelled'
      );
    });

    it('should only allow cancellation of pending or confirmed orders', async () => {
      const orderId = 'order-123';

      const deliveredOrder = {
        id: orderId,
        status: 'DELIVERED',
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          order: {
            findFirst: jest.fn().mockResolvedValue(null), // Not found in allowed statuses
          },
        });
      });

      await expect(OrderService.cancelOrder(orderId)).rejects.toThrow();
    });

    it('should restore inventory for all items', async () => {
      const orderId = 'order-123';

      const mockOrder = {
        id: orderId,
        status: 'PENDING',
        customerId: 'customer-123',
        items: [
          { productId: 'prod-1', quantity: 2 },
          { productId: 'prod-2', quantity: 3 },
        ],
      };

      const updateProductMock = jest.fn();

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          order: {
            findFirst: jest.fn().mockResolvedValue(mockOrder),
            update: jest.fn().mockResolvedValue(mockOrder),
          },
          product: {
            findUnique: jest.fn().mockResolvedValue({ stockQuantity: 10 }),
            update: updateProductMock,
          },
          inventoryLog: {
            create: jest.fn(),
          },
        });
      });

      await OrderService.cancelOrder(orderId);

      expect(updateProductMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('getOrderStatistics', () => {
    it('should return order statistics for all orders', async () => {
      mockedPrisma.order.count
        .mockResolvedValueOnce(100) // total
        .mockResolvedValueOnce(15) // pending
        .mockResolvedValueOnce(70) // completed
        .mockResolvedValueOnce(10); // cancelled

      mockedPrisma.order.aggregate.mockResolvedValue({
        _sum: { totalAmount: 50000 },
      });

      const stats = await OrderService.getOrderStatistics();

      expect(stats).toEqual({
        totalOrders: 100,
        pendingOrders: 15,
        completedOrders: 70,
        cancelledOrders: 10,
        totalRevenue: expect.any(Number),
      });
    });

    it('should filter statistics by customer ID', async () => {
      const customerId = 'customer-123';

      mockedPrisma.order.count.mockResolvedValue(0);
      mockedPrisma.order.aggregate.mockResolvedValue({
        _sum: { totalAmount: null },
      });

      await OrderService.getOrderStatistics(customerId);

      expect(mockedPrisma.order.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { customerId },
        })
      );
    });

    it('should handle null revenue', async () => {
      mockedPrisma.order.count.mockResolvedValue(0);
      mockedPrisma.order.aggregate.mockResolvedValue({
        _sum: { totalAmount: null },
      });

      const stats = await OrderService.getOrderStatistics();

      expect(stats.totalRevenue).toBeDefined();
    });
  });

  describe('calculateEstimatedDelivery', () => {
    it('should estimate 2 days for major cities', () => {
      const majorCities = ['Alger', 'Oran', 'Constantine', 'Annaba', 'Blida'];

      majorCities.forEach((city) => {
        const estimatedDate = OrderService.calculateEstimatedDelivery(city);
        const today = new Date();
        const daysDiff = Math.floor(
          (estimatedDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
        );

        expect(daysDiff).toBe(2);
      });
    });

    it('should estimate 5 days for other regions', () => {
      const otherCities = ['Tizi Ouzou', 'Bejaia', 'Setif'];

      otherCities.forEach((city) => {
        const estimatedDate = OrderService.calculateEstimatedDelivery(city);
        const today = new Date();
        const daysDiff = Math.floor(
          (estimatedDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
        );

        expect(daysDiff).toBe(5);
      });
    });

    it('should default to 5 days when region not provided', () => {
      const estimatedDate = OrderService.calculateEstimatedDelivery();
      const today = new Date();
      const daysDiff = Math.floor(
        (estimatedDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
      );

      expect(daysDiff).toBe(5);
    });
  });

  describe('getCustomerByUserId', () => {
    it('should return customer ID for user', async () => {
      const userId = 'user-123';

      mockedPrisma.customer.findUnique.mockResolvedValue({
        id: 'customer-123',
      });

      const result = await OrderService.getCustomerByUserId(userId);

      expect(result).toEqual({ id: 'customer-123' });
      expect(mockedPrisma.customer.findUnique).toHaveBeenCalledWith({
        where: { userId },
        select: { id: true },
      });
    });

    it('should return null for non-existent user', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue(null);

      const result = await OrderService.getCustomerByUserId('non-existent');

      expect(result).toBeNull();
    });
  });
});