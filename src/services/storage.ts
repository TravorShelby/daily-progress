/** 生产存储:把 AsyncStorage 适配成 core 的 KeyValueStore,复用 JsonRepository。 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { JsonRepository, type KeyValueStore, type Repository } from '@/core/repository';

const asyncStore: KeyValueStore = {
  get: (key) => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
  remove: (key) => AsyncStorage.removeItem(key),
};

export function createRepository(): Repository {
  return new JsonRepository(asyncStore);
}
