import { createCrudService } from '@/lib/crudService';
import type { Recipe } from '@/types';

export const recipeService = createCrudService<Recipe>('/recipes');
