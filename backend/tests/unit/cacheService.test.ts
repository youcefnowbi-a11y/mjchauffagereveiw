/// <reference types="jest" />
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { CacheService } from '@/services/cacheService';
import { prisma } from '@/lib/database';
import { RealtimeService } from '@/services/realtimeService';
import { logger } from '@/utils/logger';

// Mock dependencies
jest.mock('@/lib/database', () => ({
  prisma: {
    cacheEntry: {
      upsert: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
      count: jest.fn(),
    },
  },
}));

jest.mock('@/services/realtimeService', () => ({
  RealtimeService: {
    invalidateCache: jest.fn(),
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
const mockedLogger = logger as any;

describe('CacheService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Clear memory cache between tests
    (CacheService as any).memoryCache.clear();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('set', () => {
    it('should store value in both database and memory cache', async () => {
      const key = 'test-key';
      const value = { data: 'test-value' };
      const ttl = 3600;

      mockedPrisma.cacheEntry.upsert.mockResolvedValue({});

      await CacheService.set(key, value, ttl);

      expect(mockedPrisma.cacheEntry.upsert).toHaveBeenCalledWith({
        where: { key },
        update: {
          value: JSON.stringify(value),
          expiresAt: expect.any(Date),
        },
        create: {
          key,
          value: JSON.stringify(value),
          expiresAt: expect.any(Date),
        },
      });

      expect(mockedLogger.debug).toHaveBeenCalledWith(`Cache set: ${key}`);
    });

    it('should store value without expiry when ttl not provided', async () => {
      const key = 'test-key';
      const value = { data: 'test-value' };

      mockedPrisma.cacheEntry.upsert.mockResolvedValue({});

      await CacheService.set(key, value);

      expect(mockedPrisma.cacheEntry.upsert).toHaveBeenCalledWith({
        where: { key },
        update: {
          value: JSON.stringify(value),
          expiresAt: null,
        },
        create: {
          key,
          value: JSON.stringify(value),
          expiresAt: null,
        },
      });
    });

    it('should store tags in memory cache', async () => {
      const key = 'test-key';
      const value = { data: 'test-value' };
      const tags = ['products', 'featured'];

      mockedPrisma.cacheEntry.upsert.mockResolvedValue({});

      await CacheService.set(key, value, undefined, tags);

      const memoryCache = (CacheService as any).memoryCache;
      expect(memoryCache.has(key)).toBe(true);
      expect(memoryCache.get(key).tags).toEqual(tags);
    });

    it('should handle errors gracefully', async () => {
      const key = 'test-key';
      const value = { data: 'test-value' };

      mockedPrisma.cacheEntry.upsert.mockRejectedValue(
        new Error('Database error')
      );

      await CacheService.set(key, value);

      expect(mockedLogger.error).toHaveBeenCalledWith(
        `Error setting cache for key ${key}:`,
        expect.any(Error)
      );
    });
  });

  describe('get', () => {
    it('should return value from memory cache if available', async () => {
      const key = 'test-key';
      const value = { data: 'test-value' };

      // Set in memory cache directly
      (CacheService as any).memoryCache.set(key, { value });

      const result = await CacheService.get(key);

      expect(result).toEqual(value);
      expect(mockedLogger.debug).toHaveBeenCalledWith(`Cache hit (memory): ${key}`);
      expect(mockedPrisma.cacheEntry.findUnique).not.toHaveBeenCalled();
    });

    it('should return value from database if not in memory', async () => {
      const key = 'test-key';
      const value = { data: 'test-value' };

      mockedPrisma.cacheEntry.findUnique.mockResolvedValue({
        key,
        value: JSON.stringify(value),
        expiresAt: null,
      });

      const result = await CacheService.get(key);

      expect(result).toEqual(value);
      expect(mockedLogger.debug).toHaveBeenCalledWith(`Cache hit (database): ${key}`);
      
      // Check that it was added to memory cache
      const memoryCache = (CacheService as any).memoryCache;
      expect(memoryCache.has(key)).toBe(true);
    });

    it('should return null for expired memory cache entry', async () => {
      const key = 'test-key';
      const value = { data: 'test-value' };
      const expiredDate = new Date(Date.now() - 1000);

      (CacheService as any).memoryCache.set(key, {
        value,
        expiresAt: expiredDate,
      });

      mockedPrisma.cacheEntry.findUnique.mockResolvedValue(null);

      const result = await CacheService.get(key);

      expect(result).toBeNull();
      
      // Check that expired entry was removed from memory
      const memoryCache = (CacheService as any).memoryCache;
      expect(memoryCache.has(key)).toBe(false);
    });

    it('should delete expired database entry', async () => {
      const key = 'test-key';
      const expiredDate = new Date(Date.now() - 1000);

      mockedPrisma.cacheEntry.findUnique.mockResolvedValue({
        key,
        value: JSON.stringify({ data: 'test' }),
        expiresAt: expiredDate,
      });

      mockedPrisma.cacheEntry.delete.mockResolvedValue({});

      const result = await CacheService.get(key);

      expect(result).toBeNull();
      expect(mockedPrisma.cacheEntry.delete).toHaveBeenCalled();
    });

    it('should return null for non-existent key', async () => {
      const key = 'non-existent';

      mockedPrisma.cacheEntry.findUnique.mockResolvedValue(null);

      const result = await CacheService.get(key);

      expect(result).toBeNull();
      expect(mockedLogger.debug).toHaveBeenCalledWith(`Cache miss: ${key}`);
    });

    it('should handle database errors gracefully', async () => {
      const key = 'test-key';

      mockedPrisma.cacheEntry.findUnique.mockRejectedValue(
        new Error('Database error')
      );

      const result = await CacheService.get(key);

      expect(result).toBeNull();
      expect(mockedLogger.error).toHaveBeenCalledWith(
        `Error getting cache for key ${key}:`,
        expect.any(Error)
      );
    });
  });

  describe('delete', () => {
    it('should delete from both memory and database', async () => {
      const key = 'test-key';

      (CacheService as any).memoryCache.set(key, { value: 'test' });

      mockedPrisma.cacheEntry.delete.mockResolvedValue({});

      await CacheService.delete(key);

      const memoryCache = (CacheService as any).memoryCache;
      expect(memoryCache.has(key)).toBe(false);
      expect(mockedPrisma.cacheEntry.delete).toHaveBeenCalledWith({
        where: { key },
      });
      expect(mockedLogger.debug).toHaveBeenCalledWith(`Cache deleted: ${key}`);
    });

    it('should handle non-existent keys gracefully', async () => {
      const key = 'non-existent';

      mockedPrisma.cacheEntry.delete.mockRejectedValue(
        new Error('Not found')
      );

      await CacheService.delete(key);

      // Should not throw error
      expect(mockedLogger.error).not.toHaveBeenCalled();
    });

    it('should handle errors gracefully', async () => {
      const key = 'test-key';

      mockedPrisma.cacheEntry.delete.mockImplementation(() => {
        throw new Error('Unexpected error');
      });

      await CacheService.delete(key);

      expect(mockedLogger.error).toHaveBeenCalledWith(
        `Error deleting cache for key ${key}:`,
        expect.any(Error)
      );
    });
  });

  describe('deleteByPattern', () => {
    it('should delete keys matching pattern from memory and database', async () => {
      const pattern = 'products:*';

      (CacheService as any).memoryCache.set('products:1', { value: 'test1' });
      (CacheService as any).memoryCache.set('products:2', { value: 'test2' });
      (CacheService as any).memoryCache.set('categories:1', { value: 'test3' });

      mockedPrisma.cacheEntry.findMany.mockResolvedValue([
        { key: 'products:3' },
        { key: 'products:4' },
      ]);

      mockedPrisma.cacheEntry.deleteMany.mockResolvedValue({ count: 2 });

      await CacheService.deleteByPattern(pattern);

      const memoryCache = (CacheService as any).memoryCache;
      expect(memoryCache.has('products:1')).toBe(false);
      expect(memoryCache.has('products:2')).toBe(false);
      expect(memoryCache.has('categories:1')).toBe(true);

      expect(mockedPrisma.cacheEntry.deleteMany).toHaveBeenCalled();
      expect(mockedRealtimeService.invalidateCache).toHaveBeenCalled();
    });

    it('should handle complex patterns', async () => {
      const pattern = 'customer:*:orders:*';

      (CacheService as any).memoryCache.set('customer:123:orders:1', {
        value: 'test1',
      });
      (CacheService as any).memoryCache.set('customer:456:orders:2', {
        value: 'test2',
      });
      (CacheService as any).memoryCache.set('customer:123:profile', {
        value: 'test3',
      });

      mockedPrisma.cacheEntry.findMany.mockResolvedValue([]);
      mockedPrisma.cacheEntry.deleteMany.mockResolvedValue({ count: 0 });

      await CacheService.deleteByPattern(pattern);

      const memoryCache = (CacheService as any).memoryCache;
      expect(memoryCache.has('customer:123:orders:1')).toBe(false);
      expect(memoryCache.has('customer:456:orders:2')).toBe(false);
      expect(memoryCache.has('customer:123:profile')).toBe(true);
    });

    it('should handle errors gracefully', async () => {
      const pattern = 'test:*';

      mockedPrisma.cacheEntry.findMany.mockRejectedValue(
        new Error('Database error')
      );

      await CacheService.deleteByPattern(pattern);

      expect(mockedLogger.error).toHaveBeenCalledWith(
        `Error deleting cache by pattern ${pattern}:`,
        expect.any(Error)
      );
    });
  });

  describe('deleteByTags', () => {
    it('should delete entries with matching tags from memory', async () => {
      const tags = ['products', 'featured'];

      (CacheService as any).memoryCache.set('key1', {
        value: 'test1',
        tags: ['products', 'featured'],
      });
      (CacheService as any).memoryCache.set('key2', {
        value: 'test2',
        tags: ['products'],
      });
      (CacheService as any).memoryCache.set('key3', {
        value: 'test3',
        tags: ['categories'],
      });

      await CacheService.deleteByTags(tags);

      const memoryCache = (CacheService as any).memoryCache;
      expect(memoryCache.has('key1')).toBe(false);
      expect(memoryCache.has('key2')).toBe(false);
      expect(memoryCache.has('key3')).toBe(true);

      expect(mockedRealtimeService.invalidateCache).toHaveBeenCalled();
    });

    it('should handle errors gracefully', async () => {
      const tags = ['test'];

      // Simulate error in realtime service
      mockedRealtimeService.invalidateCache.mockImplementation(() => {
        throw new Error('Realtime error');
      });

      await CacheService.deleteByTags(tags);

      expect(mockedLogger.error).toHaveBeenCalled();
    });
  });

  describe('clear', () => {
    it('should clear all cache from memory and database', async () => {
      (CacheService as any).memoryCache.set('key1', { value: 'test1' });
      (CacheService as any).memoryCache.set('key2', { value: 'test2' });

      mockedPrisma.cacheEntry.deleteMany.mockResolvedValue({ count: 5 });

      await CacheService.clear();

      const memoryCache = (CacheService as any).memoryCache;
      expect(memoryCache.size).toBe(0);

      expect(mockedPrisma.cacheEntry.deleteMany).toHaveBeenCalled();
      expect(mockedLogger.info).toHaveBeenCalledWith(
        expect.stringContaining('All cache cleared')
      );
      expect(mockedRealtimeService.invalidateCache).toHaveBeenCalledWith(
        ['*'],
        'All cache cleared'
      );
    });

    it('should handle errors gracefully', async () => {
      mockedPrisma.cacheEntry.deleteMany.mockRejectedValue(
        new Error('Database error')
      );

      await CacheService.clear();

      expect(mockedLogger.error).toHaveBeenCalledWith(
        'Error clearing all cache:',
        expect.any(Error)
      );
    });
  });

  describe('cleanExpired', () => {
    it('should remove expired entries from memory and database', async () => {
      const now = new Date();
      const expiredDate = new Date(now.getTime() - 1000);
      const futureDate = new Date(now.getTime() + 10000);

      (CacheService as any).memoryCache.set('expired1', {
        value: 'test1',
        expiresAt: expiredDate,
      });
      (CacheService as any).memoryCache.set('valid1', {
        value: 'test2',
        expiresAt: futureDate,
      });

      mockedPrisma.cacheEntry.deleteMany.mockResolvedValue({ count: 3 });

      await CacheService.cleanExpired();

      const memoryCache = (CacheService as any).memoryCache;
      expect(memoryCache.has('expired1')).toBe(false);
      expect(memoryCache.has('valid1')).toBe(true);

      expect(mockedPrisma.cacheEntry.deleteMany).toHaveBeenCalledWith({
        where: {
          expiresAt: {
            lte: expect.any(Date),
          },
        },
      });

      expect(mockedLogger.debug).toHaveBeenCalledWith(
        expect.stringContaining('Expired cache cleaned')
      );
    });

    it('should handle errors gracefully', async () => {
      mockedPrisma.cacheEntry.deleteMany.mockRejectedValue(
        new Error('Database error')
      );

      await CacheService.cleanExpired();

      expect(mockedLogger.error).toHaveBeenCalledWith(
        'Error cleaning expired cache:',
        expect.any(Error)
      );
    });
  });

  describe('getStats', () => {
    it('should return cache statistics', async () => {
      (CacheService as any).memoryCache.set('key1', { value: 'test1' });
      (CacheService as any).memoryCache.set('key2', { value: 'test2' });

      mockedPrisma.cacheEntry.count
        .mockResolvedValueOnce(10)
        .mockResolvedValueOnce(3);

      const stats = await CacheService.getStats();

      expect(stats).toEqual({
        memoryEntries: 2,
        databaseEntries: 10,
        expiredEntries: 3,
        totalEntries: 12,
      });
    });

    it('should handle errors gracefully', async () => {
      mockedPrisma.cacheEntry.count.mockRejectedValue(
        new Error('Database error')
      );

      const stats = await CacheService.getStats();

      expect(stats.memoryEntries).toBeGreaterThanOrEqual(0);
      expect(stats.databaseEntries).toBe(0);
      expect(mockedLogger.error).toHaveBeenCalled();
    });
  });

  describe('remember', () => {
    it('should return cached value if available', async () => {
      const key = 'test-key';
      const cachedValue = { data: 'cached' };

      (CacheService as any).memoryCache.set(key, { value: cachedValue });

      const fetcher = jest.fn();
      const result = await CacheService.remember(key, fetcher, 3600);

      expect(result).toEqual(cachedValue);
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('should fetch and cache value if not available', async () => {
      const key = 'test-key';
      const fetchedValue = { data: 'fetched' };

      mockedPrisma.cacheEntry.findUnique.mockResolvedValue(null);
      mockedPrisma.cacheEntry.upsert.mockResolvedValue({});

      const fetcher = jest.fn().mockResolvedValue(fetchedValue);
      const result = await CacheService.remember(key, fetcher, 3600);

      expect(result).toEqual(fetchedValue);
      expect(fetcher).toHaveBeenCalled();
      expect(mockedPrisma.cacheEntry.upsert).toHaveBeenCalled();
    });

    it('should support tags', async () => {
      const key = 'test-key';
      const fetchedValue = { data: 'fetched' };
      const tags = ['products', 'featured'];

      mockedPrisma.cacheEntry.findUnique.mockResolvedValue(null);
      mockedPrisma.cacheEntry.upsert.mockResolvedValue({});

      const fetcher = jest.fn().mockResolvedValue(fetchedValue);
      await CacheService.remember(key, fetcher, 3600, tags);

      const memoryCache = (CacheService as any).memoryCache;
      expect(memoryCache.get(key).tags).toEqual(tags);
    });
  });

  describe('invalidateProductCache', () => {
    it('should invalidate all product-related caches', async () => {
      const deleteByPatternSpy = jest
        .spyOn(CacheService, 'deleteByPattern')
        .mockResolvedValue();

      await CacheService.invalidateProductCache();

      expect(deleteByPatternSpy).toHaveBeenCalledWith('products:*');
      expect(deleteByPatternSpy).toHaveBeenCalledWith('categories:*');
      expect(deleteByPatternSpy).toHaveBeenCalledWith('manufacturers:*');
      expect(deleteByPatternSpy).toHaveBeenCalledWith('featured_products:*');

      deleteByPatternSpy.mockRestore();
    });

    it('should invalidate specific product cache when productId provided', async () => {
      const productId = 'prod-123';
      const deleteByPatternSpy = jest
        .spyOn(CacheService, 'deleteByPattern')
        .mockResolvedValue();

      await CacheService.invalidateProductCache(productId);

      expect(deleteByPatternSpy).toHaveBeenCalledWith(`product:${productId}:*`);

      deleteByPatternSpy.mockRestore();
    });
  });

  describe('invalidateOrderCache', () => {
    it('should invalidate all order-related caches', async () => {
      const deleteByPatternSpy = jest
        .spyOn(CacheService, 'deleteByPattern')
        .mockResolvedValue();

      await CacheService.invalidateOrderCache();

      expect(deleteByPatternSpy).toHaveBeenCalledWith('orders:*');

      deleteByPatternSpy.mockRestore();
    });

    it('should invalidate customer-specific order cache', async () => {
      const customerId = 'customer-123';
      const deleteByPatternSpy = jest
        .spyOn(CacheService, 'deleteByPattern')
        .mockResolvedValue();

      await CacheService.invalidateOrderCache(customerId);

      expect(deleteByPatternSpy).toHaveBeenCalledWith(
        `customer:${customerId}:orders:*`
      );

      deleteByPatternSpy.mockRestore();
    });

    it('should invalidate specific order cache', async () => {
      const orderId = 'order-123';
      const deleteByPatternSpy = jest
        .spyOn(CacheService, 'deleteByPattern')
        .mockResolvedValue();

      await CacheService.invalidateOrderCache(undefined, orderId);

      expect(deleteByPatternSpy).toHaveBeenCalledWith(`order:${orderId}:*`);

      deleteByPatternSpy.mockRestore();
    });
  });

  describe('invalidateCustomerCache', () => {
    it('should invalidate all customer-related caches', async () => {
      const deleteByPatternSpy = jest
        .spyOn(CacheService, 'deleteByPattern')
        .mockResolvedValue();

      await CacheService.invalidateCustomerCache();

      expect(deleteByPatternSpy).toHaveBeenCalledWith('customers:*');

      deleteByPatternSpy.mockRestore();
    });

    it('should invalidate specific customer cache', async () => {
      const customerId = 'customer-123';
      const deleteByPatternSpy = jest
        .spyOn(CacheService, 'deleteByPattern')
        .mockResolvedValue();

      await CacheService.invalidateCustomerCache(customerId);

      expect(deleteByPatternSpy).toHaveBeenCalledWith(
        `customer:${customerId}:*`
      );

      deleteByPatternSpy.mockRestore();
    });
  });
});