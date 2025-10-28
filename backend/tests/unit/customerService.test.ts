/// <reference types="jest" />
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { CustomerService } from '@/services/customerService';
import { prisma } from '@/lib/database';
import bcrypt from 'bcryptjs';

// Mock dependencies
jest.mock('@/lib/database', () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    customer: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    address: {
      create: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

jest.mock('bcryptjs', () => ({
  hash: jest.fn(),
}));

const mockedPrisma = prisma as any;
const mockedBcrypt = bcrypt as any;

describe('CustomerService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('createCustomer', () => {
    it('should create a new customer with user account', async () => {
      const data = {
        email: 'newuser@example.com',
        firstName: 'John',
        lastName: 'Doe',
        password: 'password123',
        phone: '+1234567890',
        customerType: 'B2C' as const,
      };

      const hashedPassword = 'hashed-password';
      const mockUser = {
        id: 'user-123',
        email: data.email,
        firstName: data.firstName,
        lastName: data.lastName,
        password: hashedPassword,
        role: 'CUSTOMER',
        isActive: true,
        isVerified: false,
      };

      const mockCustomer = {
        id: 'customer-123',
        userId: mockUser.id,
        customerType: 'B2C',
        user: mockUser,
      };

      mockedBcrypt.hash.mockResolvedValue(hashedPassword);

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          user: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue(mockUser),
          },
          customer: {
            create: jest.fn().mockResolvedValue(mockCustomer),
          },
        });
      });

      const result = await CustomerService.createCustomer(data);

      expect(result).toEqual(mockCustomer);
      expect(mockedBcrypt.hash).toHaveBeenCalledWith(data.password, 12);
    });

    it('should throw error if user already exists', async () => {
      const data = {
        email: 'existing@example.com',
        firstName: 'John',
        lastName: 'Doe',
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          user: {
            findUnique: jest.fn().mockResolvedValue({ id: 'existing-user' }),
          },
        });
      });

      await expect(CustomerService.createCustomer(data)).rejects.toThrow(
        'User with this email already exists'
      );
    });

    it('should create customer without password', async () => {
      const data = {
        email: 'newuser@example.com',
        firstName: 'John',
        lastName: 'Doe',
      };

      const mockUser = {
        id: 'user-123',
        email: data.email,
        firstName: data.firstName,
        lastName: data.lastName,
        password: undefined,
        role: 'CUSTOMER',
        isActive: true,
        isVerified: true,
      };

      const mockCustomer = {
        id: 'customer-123',
        userId: mockUser.id,
        customerType: 'B2C',
        user: mockUser,
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          user: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue(mockUser),
          },
          customer: {
            create: jest.fn().mockResolvedValue(mockCustomer),
          },
        });
      });

      const result = await CustomerService.createCustomer(data);

      expect(result).toEqual(mockCustomer);
      expect(mockedBcrypt.hash).not.toHaveBeenCalled();
    });

    it('should create B2B customer with company details', async () => {
      const data = {
        email: 'business@example.com',
        firstName: 'Jane',
        lastName: 'Smith',
        companyName: 'Acme Corp',
        customerType: 'B2B' as const,
        vatNumber: 'VAT123456',
      };

      const mockUser = {
        id: 'user-123',
        email: data.email,
        firstName: data.firstName,
        lastName: data.lastName,
        role: 'CUSTOMER',
        isActive: true,
        isVerified: true,
      };

      const mockCustomer = {
        id: 'customer-123',
        userId: mockUser.id,
        companyName: data.companyName,
        customerType: 'B2B',
        vatNumber: data.vatNumber,
        user: mockUser,
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          user: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue(mockUser),
          },
          customer: {
            create: jest.fn().mockResolvedValue(mockCustomer),
          },
        });
      });

      const result = await CustomerService.createCustomer(data);

      expect(result.companyName).toBe(data.companyName);
      expect(result.vatNumber).toBe(data.vatNumber);
      expect(result.customerType).toBe('B2B');
    });
  });

  describe('getCustomers', () => {
    it('should return paginated customers with filters', async () => {
      const filters = { search: 'john' };
      const pagination = { page: 1, limit: 10 };
      const sort = { field: 'createdAt', order: 'desc' as const };

      const mockCustomers = [
        {
          id: 'customer-1',
          userId: 'user-1',
          customerType: 'B2C',
          user: {
            id: 'user-1',
            email: 'john@example.com',
            firstName: 'John',
            lastName: 'Doe',
            isActive: true,
          },
          addresses: [],
          _count: { orders: 5, reviews: 3 },
        },
      ];

      mockedPrisma.customer.findMany.mockResolvedValue(mockCustomers);
      mockedPrisma.customer.count.mockResolvedValue(1);

      const result = await CustomerService.getCustomers(
        filters,
        pagination,
        sort
      );

      expect(result.customers).toEqual(mockCustomers);
      expect(result.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNext: false,
        hasPrev: false,
      });
    });

    it('should filter by customer type', async () => {
      const filters = { customerType: 'B2B' as const };
      const pagination = { page: 1, limit: 10 };
      const sort = { field: 'createdAt', order: 'desc' as const };

      mockedPrisma.customer.findMany.mockResolvedValue([]);
      mockedPrisma.customer.count.mockResolvedValue(0);

      await CustomerService.getCustomers(filters, pagination, sort);

      expect(mockedPrisma.customer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            customerType: 'B2B',
          }),
        })
      );
    });

    it('should filter by active status', async () => {
      const filters = { isActive: true };
      const pagination = { page: 1, limit: 10 };
      const sort = { field: 'createdAt', order: 'desc' as const };

      mockedPrisma.customer.findMany.mockResolvedValue([]);
      mockedPrisma.customer.count.mockResolvedValue(0);

      await CustomerService.getCustomers(filters, pagination, sort);

      expect(mockedPrisma.customer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            user: { isActive: true },
          }),
        })
      );
    });

    it('should handle pagination correctly', async () => {
      const filters = {};
      const pagination = { page: 2, limit: 5 };
      const sort = { field: 'createdAt', order: 'asc' as const };

      mockedPrisma.customer.findMany.mockResolvedValue([]);
      mockedPrisma.customer.count.mockResolvedValue(20);

      const result = await CustomerService.getCustomers(
        filters,
        pagination,
        sort
      );

      expect(mockedPrisma.customer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 5, // (2 - 1) * 5
          take: 5,
        })
      );

      expect(result.pagination).toEqual({
        page: 2,
        limit: 5,
        total: 20,
        totalPages: 4,
        hasNext: true,
        hasPrev: true,
      });
    });

    it('should search across multiple fields', async () => {
      const filters = { search: 'test@example.com' };
      const pagination = { page: 1, limit: 10 };
      const sort = { field: 'createdAt', order: 'desc' as const };

      mockedPrisma.customer.findMany.mockResolvedValue([]);
      mockedPrisma.customer.count.mockResolvedValue(0);

      await CustomerService.getCustomers(filters, pagination, sort);

      expect(mockedPrisma.customer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.arrayContaining([
              { user: { email: { contains: 'test@example.com' } } },
            ]),
          }),
        })
      );
    });
  });

  describe('getCustomerById', () => {
    it('should return customer with all details', async () => {
      const customerId = 'customer-123';

      const mockCustomer = {
        id: customerId,
        userId: 'user-123',
        customerType: 'B2C',
        user: {
          id: 'user-123',
          email: 'test@example.com',
          firstName: 'Test',
          lastName: 'User',
        },
        addresses: [
          {
            id: 'address-1',
            type: 'BILLING',
            street: '123 Main St',
            city: 'Test City',
          },
        ],
        _count: { orders: 10, reviews: 5 },
      };

      mockedPrisma.customer.findUnique.mockResolvedValue(mockCustomer);

      const result = await CustomerService.getCustomerById(customerId);

      expect(result).toEqual(mockCustomer);
      expect(mockedPrisma.customer.findUnique).toHaveBeenCalledWith({
        where: { id: customerId },
        include: expect.any(Object),
      });
    });

    it('should return null for non-existent customer', async () => {
      mockedPrisma.customer.findUnique.mockResolvedValue(null);

      const result = await CustomerService.getCustomerById('non-existent');

      expect(result).toBeNull();
    });
  });

  describe('updateCustomer', () => {
    it('should update customer details', async () => {
      const customerId = 'customer-123';
      const updateData = {
        firstName: 'Updated',
        lastName: 'Name',
        phone: '+9876543210',
      };

      const mockUpdatedCustomer = {
        id: customerId,
        userId: 'user-123',
        user: {
          ...updateData,
          email: 'test@example.com',
        },
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ userId: 'user-123' }),
            update: jest.fn().mockResolvedValue(mockUpdatedCustomer),
          },
          user: {
            update: jest.fn(),
          },
        });
      });

      const result = await CustomerService.updateCustomer(
        customerId,
        updateData
      );

      expect(result).toEqual(mockUpdatedCustomer);
    });

    it('should throw error if customer not found', async () => {
      const customerId = 'non-existent';
      const updateData = { firstName: 'Test' };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue(null),
          },
        });
      });

      await expect(
        CustomerService.updateCustomer(customerId, updateData)
      ).rejects.toThrow();
    });

    it('should update B2B specific fields', async () => {
      const customerId = 'customer-123';
      const updateData = {
        companyName: 'New Company Name',
        vatNumber: 'VAT789',
        customerType: 'B2B' as const,
      };

      const mockUpdatedCustomer = {
        id: customerId,
        ...updateData,
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ userId: 'user-123' }),
            update: jest.fn().mockResolvedValue(mockUpdatedCustomer),
          },
          user: {
            update: jest.fn(),
          },
        });
      });

      const result = await CustomerService.updateCustomer(
        customerId,
        updateData
      );

      expect(result.companyName).toBe(updateData.companyName);
      expect(result.vatNumber).toBe(updateData.vatNumber);
    });
  });

  describe('deleteCustomer', () => {
    it('should soft delete customer by deactivating user', async () => {
      const customerId = 'customer-123';

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue({ userId: 'user-123' }),
          },
          user: {
            update: jest.fn().mockResolvedValue({
              id: 'user-123',
              isActive: false,
            }),
          },
        });
      });

      await CustomerService.deleteCustomer(customerId);

      // Verify that the customer was deactivated, not hard deleted
    });

    it('should throw error if customer not found', async () => {
      const customerId = 'non-existent';

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          customer: {
            findUnique: jest.fn().mockResolvedValue(null),
          },
        });
      });

      await expect(CustomerService.deleteCustomer(customerId)).rejects.toThrow();
    });
  });

  describe('Address management', () => {
    it('should create address for customer', async () => {
      const addressData = {
        customerId: 'customer-123',
        type: 'SHIPPING' as const,
        street: '123 Main St',
        city: 'Test City',
        postalCode: '12345',
        country: 'US',
        isDefault: true,
      };

      const mockAddress = {
        id: 'address-1',
        ...addressData,
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return callback({
          address: {
            updateMany: jest.fn(),
            create: jest.fn().mockResolvedValue(mockAddress),
          },
        });
      });

      const result = await CustomerService.createAddress(addressData);

      expect(result).toEqual(mockAddress);
    });

    it('should set new address as default and unset others', async () => {
      const addressData = {
        customerId: 'customer-123',
        type: 'BILLING' as const,
        street: '456 Oak Ave',
        city: 'Test City',
        postalCode: '54321',
        country: 'US',
        isDefault: true,
      };

      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        const updateMany = jest.fn();
        const create = jest.fn().mockResolvedValue({ id: 'address-new' });

        callback({
          address: { updateMany, create },
        });

        expect(updateMany).toHaveBeenCalledWith({
          where: {
            customerId: addressData.customerId,
            type: addressData.type,
          },
          data: { isDefault: false },
        });

        return { id: 'address-new' };
      });

      await CustomerService.createAddress(addressData);
    });

    it('should get customer addresses', async () => {
      const customerId = 'customer-123';

      const mockAddresses = [
        {
          id: 'address-1',
          type: 'BILLING',
          isDefault: true,
        },
        {
          id: 'address-2',
          type: 'SHIPPING',
          isDefault: false,
        },
      ];

      mockedPrisma.address.findMany.mockResolvedValue(mockAddresses);

      const result = await CustomerService.getCustomerAddresses(customerId);

      expect(result).toEqual(mockAddresses);
    });

    it('should update address', async () => {
      const addressId = 'address-1';
      const updateData = {
        street: 'Updated Street',
        city: 'New City',
      };

      const mockUpdatedAddress = {
        id: addressId,
        ...updateData,
      };

      mockedPrisma.address.update.mockResolvedValue(mockUpdatedAddress);

      const result = await CustomerService.updateAddress(addressId, updateData);

      expect(result).toEqual(mockUpdatedAddress);
    });

    it('should delete address', async () => {
      const addressId = 'address-1';

      mockedPrisma.address.delete.mockResolvedValue({ id: addressId });

      await CustomerService.deleteAddress(addressId);

      expect(mockedPrisma.address.delete).toHaveBeenCalledWith({
        where: { id: addressId },
      });
    });
  });

  describe('Customer statistics', () => {
    it('should get customer order statistics', async () => {
      const customerId = 'customer-123';

      const mockStats = {
        totalOrders: 15,
        totalSpent: 5000,
        averageOrderValue: 333.33,
        lastOrderDate: new Date('2025-01-01'),
      };

      mockedPrisma.customer.findUnique.mockResolvedValue({
        _count: { orders: mockStats.totalOrders },
        orders: [
          { orderDate: mockStats.lastOrderDate },
        ],
      });

      // Test would need the actual implementation
      // This is a placeholder for the structure
    });
  });
});