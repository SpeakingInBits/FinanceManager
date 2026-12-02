import { describe, it, expect } from 'vitest';
import {
  categoryBreakdown,
  categoryBreakdownBySubcategory,
  buildSankeyGraph,
  expenseBreakdownWithBudgets,
} from './chart-utils';
import type { Transaction } from '@/models/transaction';
import type { Category } from '@/models/category';
import type { Budget } from '@/models/budget';

function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 't1',
    type: 'expense',
    amount: 1000,
    date: 0,
    categoryId: null,
    subcategoryId: null,
    budgetId: null,
    note: '',
    recurrence: null,
    recurrenceEnd: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: 'c1',
    name: 'Food',
    parentId: null,
    color: '#ff0000',
    createdAt: 0,
    ...overrides,
  };
}

function makeBudget(overrides: Partial<Budget> = {}): Budget {
  return {
    id: 'b1',
    name: 'Vacation',
    description: '',
    targetAmount: 10000,
    periodType: 'monthly',
    startDate: 0,
    endDate: null,
    categoryId: null,
    subcategoryId: null,
    createdAt: 0,
    ...overrides,
  };
}

describe('categoryBreakdown', () => {
  it('aggregates totals per category for the given type', () => {
    const categories = [makeCategory({ id: 'food', name: 'Food', color: '#111' })];
    const transactions = [
      makeTransaction({ categoryId: 'food', amount: 1000 }),
      makeTransaction({ categoryId: 'food', amount: 500 }),
    ];
    const result = categoryBreakdown(transactions, categories, 'expense');
    expect(result).toEqual([{ categoryId: 'food', categoryName: 'Food', total: 1500, color: '#111' }]);
  });

  it('excludes transactions of the other type', () => {
    const transactions = [makeTransaction({ type: 'income', categoryId: 'food' })];
    expect(categoryBreakdown(transactions, [], 'expense')).toEqual([]);
  });

  it('groups uncategorized transactions together', () => {
    const transactions = [
      makeTransaction({ categoryId: null, amount: 300 }),
      makeTransaction({ categoryId: null, amount: 200 }),
    ];
    const result = categoryBreakdown(transactions, [], 'expense');
    expect(result).toEqual([
      { categoryId: 'uncategorized', categoryName: 'Uncategorized', total: 500, color: '#9aa0a6' },
    ]);
  });

  it('falls back to Unknown/gray for a categoryId with no matching category', () => {
    const transactions = [makeTransaction({ categoryId: 'missing', amount: 100 })];
    const result = categoryBreakdown(transactions, [], 'expense');
    expect(result[0]).toEqual({
      categoryId: 'missing',
      categoryName: 'Unknown',
      total: 100,
      color: '#9aa0a6',
    });
  });

  it('sorts slices by total descending', () => {
    const categories = [
      makeCategory({ id: 'a', name: 'A' }),
      makeCategory({ id: 'b', name: 'B' }),
    ];
    const transactions = [
      makeTransaction({ categoryId: 'a', amount: 100 }),
      makeTransaction({ categoryId: 'b', amount: 900 }),
    ];
    const result = categoryBreakdown(transactions, categories, 'expense');
    expect(result.map((s) => s.categoryId)).toEqual(['b', 'a']);
  });
});

describe('buildSankeyGraph', () => {
  it('builds income and expense nodes flowing through a Total node when no budget is linked', () => {
    const categories = [
      makeCategory({ id: 'salary', name: 'Salary' }),
      makeCategory({ id: 'rent', name: 'Rent' }),
    ];
    const transactions = [
      makeTransaction({ type: 'income', categoryId: 'salary', amount: 5000 }),
      makeTransaction({ type: 'expense', categoryId: 'rent', amount: 2000 }),
    ];
    const graph = buildSankeyGraph(transactions, categories, []);
    expect(graph.nodes.map((n) => n.name)).toEqual(['Salary', 'Total', 'Rent']);
    expect(graph.links).toEqual([
      { source: 0, target: 1, value: 5000 },
      { source: 1, target: 2, value: 2000 },
    ]);
  });

  it('omits zero-value links', () => {
    const graph = buildSankeyGraph([], [], []);
    expect(graph.links).toEqual([]);
    expect(graph.nodes.map((n) => n.name)).toEqual(['Total']);
  });

  it('routes income and expense through a budget node when transactions are linked to it', () => {
    const categories = [
      makeCategory({ id: 'salary', name: 'Salary' }),
      makeCategory({ id: 'flights', name: 'Flights' }),
    ];
    const budgets = [makeBudget({ id: 'vacation', name: 'Vacation' })];
    const transactions = [
      makeTransaction({ type: 'income', categoryId: 'salary', amount: 3000, budgetId: 'vacation' }),
      makeTransaction({ type: 'expense', categoryId: 'flights', amount: 1000, budgetId: 'vacation' }),
    ];
    const graph = buildSankeyGraph(transactions, categories, budgets);
    expect(graph.nodes.map((n) => n.name)).toEqual(['Salary', 'Vacation', 'Total', 'Flights']);
    expect(graph.links).toEqual([
      { source: 0, target: 1, value: 3000 },
      { source: 1, target: 3, value: 1000 },
    ]);
  });

  it('routes allocation (fill) transactions from Total into the budget node', () => {
    const categories = [
      makeCategory({ id: 'salary', name: 'Salary' }),
      makeCategory({ id: 'flights', name: 'Flights' }),
    ];
    const budgets = [makeBudget({ id: 'vacation', name: 'Vacation' })];
    const transactions = [
      makeTransaction({ type: 'income', categoryId: 'salary', amount: 5000 }),
      makeTransaction({ type: 'allocation', categoryId: null, amount: 3000, budgetId: 'vacation' }),
      makeTransaction({ type: 'expense', categoryId: 'flights', amount: 1000, budgetId: 'vacation' }),
    ];
    const graph = buildSankeyGraph(transactions, categories, budgets);
    expect(graph.nodes.map((n) => n.name)).toEqual(['Salary', 'Vacation', 'Total', 'Flights']);
    expect(graph.links).toEqual([
      // Salary -> Total (full paycheck), Total -> Vacation (the fill), Vacation -> Flights (spend).
      { source: 0, target: 2, value: 5000 },
      { source: 2, target: 1, value: 3000 },
      { source: 1, target: 3, value: 1000 },
    ]);
  });

  it('ignores an allocation whose budget no longer exists', () => {
    const transactions = [
      makeTransaction({ type: 'allocation', categoryId: null, amount: 3000, budgetId: 'ghost' }),
    ];
    const graph = buildSankeyGraph(transactions, [], []);
    expect(graph.links).toEqual([]);
  });

  it('excludes budgets with no linked transactions from the node list', () => {
    const budgets = [makeBudget({ id: 'unused', name: 'Unused' })];
    const graph = buildSankeyGraph([], [], budgets);
    expect(graph.nodes.map((n) => n.name)).not.toContain('Unused');
  });

  it('flags only budget nodes as isBudget, so they can be rendered distinctly', () => {
    const categories = [
      makeCategory({ id: 'salary', name: 'Salary' }),
      makeCategory({ id: 'flights', name: 'Flights' }),
    ];
    const budgets = [makeBudget({ id: 'vacation', name: 'Vacation' })];
    const transactions = [
      makeTransaction({ type: 'income', categoryId: 'salary', amount: 3000, budgetId: 'vacation' }),
      makeTransaction({ type: 'expense', categoryId: 'flights', amount: 1000, budgetId: 'vacation' }),
    ];
    const graph = buildSankeyGraph(transactions, categories, budgets);
    const byName = new Map(graph.nodes.map((n) => [n.name, n.isBudget]));
    expect(byName.get('Vacation')).toBe(true);
    expect(byName.get('Salary')).toBeFalsy();
    expect(byName.get('Total')).toBeFalsy();
    expect(byName.get('Flights')).toBeFalsy();
  });
});

describe('categoryBreakdownBySubcategory', () => {
  it('returns a single unsplit slice for a category with no subcategory usage', () => {
    const categories = [makeCategory({ id: 'food', name: 'Food', color: '#111' })];
    const transactions = [
      makeTransaction({ categoryId: 'food', amount: 1000 }),
      makeTransaction({ categoryId: 'food', amount: 500 }),
    ];
    const result = categoryBreakdownBySubcategory(transactions, categories, 'expense');
    expect(result).toHaveLength(1);
    expect(result[0]!.total).toBe(1500);
    expect(result[0]!.slices).toHaveLength(1);
    expect(result[0]!.slices[0]).toMatchObject({ label: 'Food', total: 1500, color: '#111' });
  });

  it('splits a category into one slice per subcategory in use', () => {
    const categories = [
      makeCategory({ id: 'travel', name: 'Travel', color: '#2f6fed' }),
      makeCategory({ id: 'flights', name: 'Flights', parentId: 'travel' }),
      makeCategory({ id: 'hotels', name: 'Hotels', parentId: 'travel' }),
    ];
    const transactions = [
      makeTransaction({ categoryId: 'travel', subcategoryId: 'flights', amount: 600 }),
      makeTransaction({ categoryId: 'travel', subcategoryId: 'hotels', amount: 400 }),
    ];
    const result = categoryBreakdownBySubcategory(transactions, categories, 'expense');
    expect(result).toHaveLength(1);
    expect(result[0]!.total).toBe(1000);
    const labels = result[0]!.slices.map((s) => s.label);
    expect(labels.sort()).toEqual(['Flights', 'Hotels']);
  });

  it('buckets direct (no-subcategory) transactions as "Other" when siblings have real subcategories', () => {
    const categories = [
      makeCategory({ id: 'travel', name: 'Travel' }),
      makeCategory({ id: 'flights', name: 'Flights', parentId: 'travel' }),
    ];
    const transactions = [
      makeTransaction({ categoryId: 'travel', subcategoryId: 'flights', amount: 600 }),
      makeTransaction({ categoryId: 'travel', subcategoryId: null, amount: 400 }),
    ];
    const result = categoryBreakdownBySubcategory(transactions, categories, 'expense');
    const other = result[0]!.slices.find((s) => s.subcategoryId === null);
    expect(other?.label).toBe('Other');
    expect(other?.total).toBe(400);
  });

  it('gives each subcategory slice its own assigned color', () => {
    const categories = [
      makeCategory({ id: 'travel', name: 'Travel', color: '#2f6fed' }),
      makeCategory({ id: 'flights', name: 'Flights', parentId: 'travel', color: '#00ff00' }),
      makeCategory({ id: 'hotels', name: 'Hotels', parentId: 'travel', color: '#0000ff' }),
    ];
    const transactions = [
      makeTransaction({ categoryId: 'travel', subcategoryId: 'flights', amount: 600 }),
      makeTransaction({ categoryId: 'travel', subcategoryId: 'hotels', amount: 400 }),
    ];
    const result = categoryBreakdownBySubcategory(transactions, categories, 'expense');
    const byLabel = new Map(result[0]!.slices.map((s) => [s.label, s.color]));
    expect(byLabel.get('Flights')).toBe('#00ff00');
    expect(byLabel.get('Hotels')).toBe('#0000ff');
  });

  it('falls back to the parent category color for the "Other" bucket', () => {
    const categories = [
      makeCategory({ id: 'travel', name: 'Travel', color: '#2f6fed' }),
      makeCategory({ id: 'flights', name: 'Flights', parentId: 'travel', color: '#00ff00' }),
    ];
    const transactions = [
      makeTransaction({ categoryId: 'travel', subcategoryId: 'flights', amount: 600 }),
      makeTransaction({ categoryId: 'travel', subcategoryId: null, amount: 400 }),
    ];
    const result = categoryBreakdownBySubcategory(transactions, categories, 'expense');
    const other = result[0]!.slices.find((s) => s.subcategoryId === null);
    expect(other?.color).toBe('#2f6fed');
  });

  it('falls back to the parent category color when a subcategory is missing from the list', () => {
    const categories = [makeCategory({ id: 'travel', name: 'Travel', color: '#2f6fed' })];
    const transactions = [
      makeTransaction({ categoryId: 'travel', subcategoryId: 'ghost', amount: 600 }),
      makeTransaction({ categoryId: 'travel', subcategoryId: null, amount: 400 }),
    ];
    const result = categoryBreakdownBySubcategory(transactions, categories, 'expense');
    const ghost = result[0]!.slices.find((s) => s.subcategoryId === 'ghost');
    expect(ghost?.label).toBe('Unknown');
    expect(ghost?.color).toBe('#2f6fed');
  });

  it('sorts groups by total descending, and slices within a group by total descending', () => {
    const categories = [
      makeCategory({ id: 'travel', name: 'Travel' }),
      makeCategory({ id: 'flights', name: 'Flights', parentId: 'travel' }),
      makeCategory({ id: 'hotels', name: 'Hotels', parentId: 'travel' }),
      makeCategory({ id: 'food', name: 'Food' }),
    ];
    const transactions = [
      makeTransaction({ categoryId: 'food', amount: 100 }),
      makeTransaction({ categoryId: 'travel', subcategoryId: 'hotels', amount: 200 }),
      makeTransaction({ categoryId: 'travel', subcategoryId: 'flights', amount: 900 }),
    ];
    const result = categoryBreakdownBySubcategory(transactions, categories, 'expense');
    expect(result.map((g) => g.categoryName)).toEqual(['Travel', 'Food']);
    expect(result[0]!.slices.map((s) => s.label)).toEqual(['Flights', 'Hotels']);
  });

  it('groups uncategorized transactions together as their own unsplit slice', () => {
    const transactions = [makeTransaction({ categoryId: null, amount: 300 })];
    const result = categoryBreakdownBySubcategory(transactions, [], 'expense');
    expect(result).toEqual([
      {
        categoryId: 'uncategorized',
        categoryName: 'Uncategorized',
        color: '#9aa0a6',
        total: 300,
        slices: [
          {
            key: 'uncategorized:none',
            categoryId: 'uncategorized',
            subcategoryId: null,
            label: 'Uncategorized',
            total: 300,
            color: '#9aa0a6',
          },
        ],
      },
    ]);
  });
});

describe('buildSankeyGraph withdrawals', () => {
  it('adds a withdrawal as its own "From <budget>" source flowing into Total', () => {
    const categories = [makeCategory({ id: 'salary', name: 'Salary' })];
    const transactions = [
      makeTransaction({ type: 'income', categoryId: 'salary', amount: 5000 }),
      makeTransaction({ type: 'withdrawal', budgetId: 'b1', amount: 1500 }),
    ];
    const graph = buildSankeyGraph(transactions, categories, [makeBudget({ id: 'b1' })]);
    expect(graph.nodes.map((n) => n.name)).toEqual(['Salary', 'From Vacation', 'Total']);
    expect(graph.nodes[1]).toMatchObject({ isBudget: true });
    expect(graph.links).toEqual([
      { source: 0, target: 2, value: 5000 },
      { source: 1, target: 2, value: 1500 },
    ]);
  });

  it('keeps the graph acyclic when a budget is both filled and withdrawn from', () => {
    const transactions = [
      makeTransaction({ id: 'f', type: 'allocation', budgetId: 'b1', amount: 3000 }),
      makeTransaction({ id: 'w', type: 'withdrawal', budgetId: 'b1', amount: 1000 }),
    ];
    const graph = buildSankeyGraph(transactions, [], [makeBudget({ id: 'b1' })]);
    expect(graph.nodes.map((n) => n.name)).toEqual(['From Vacation', 'Vacation', 'Total']);
    expect(graph.links).toEqual([
      { source: 0, target: 2, value: 1000 },
      { source: 2, target: 1, value: 3000 },
    ]);
    // Every link points strictly between distinct nodes with no path back to its source.
    const targetsOf = (n: number) => graph.links.filter((l) => l.source === n).map((l) => l.target);
    const reaches = (from: number, to: number, seen = new Set<number>()): boolean =>
      targetsOf(from).some((t) => t === to || (!seen.has(t) && seen.add(t) && reaches(t, to, seen)));
    graph.nodes.forEach((_, i) => expect(reaches(i, i)).toBe(false));
  });

  it('skips a withdrawal whose budget no longer exists', () => {
    const graph = buildSankeyGraph(
      [makeTransaction({ type: 'withdrawal', budgetId: 'gone', amount: 1000 })],
      [],
      [],
    );
    expect(graph.nodes.map((n) => n.name)).toEqual(['Total']);
    expect(graph.links).toEqual([]);
  });
});

describe('expenseBreakdownWithBudgets', () => {
  const categories = [
    makeCategory({ id: 'food', name: 'Food' }),
    makeCategory({ id: 'groceries', name: 'Groceries', parentId: 'food' }),
    makeCategory({ id: 'travel', name: 'Travel' }),
  ];

  it('keeps budget-paid spending in its own category slice and reports the budget-paid part', () => {
    const groups = expenseBreakdownWithBudgets(
      [
        makeTransaction({ id: 'a', categoryId: 'food', amount: 1000 }),
        makeTransaction({ id: 'b', categoryId: 'food', amount: 3000, budgetId: 'b1' }),
        makeTransaction({ id: 'c', categoryId: 'travel', amount: 2000, budgetId: 'b2' }),
      ],
      categories,
    );
    expect(groups.map((g) => [g.categoryName, g.total, g.budgetTotal])).toEqual([
      ['Food', 4000, 3000],
      ['Travel', 2000, 2000],
    ]);
    expect(groups[0]!.slices).toHaveLength(1);
    expect(groups[0]!.slices[0]!.budgetTotal).toBe(3000);
  });

  it('tracks the budget-paid part per subcategory', () => {
    const [food] = expenseBreakdownWithBudgets(
      [
        makeTransaction({ id: 'a', categoryId: 'food', subcategoryId: 'groceries', amount: 500, budgetId: 'b1' }),
        makeTransaction({ id: 'b', categoryId: 'food', subcategoryId: 'groceries', amount: 1500 }),
        makeTransaction({ id: 'c', categoryId: 'food', amount: 800 }),
      ],
      categories,
    );
    expect(food!.budgetTotal).toBe(500);
    expect(food!.slices.map((s) => [s.label, s.total, s.budgetTotal])).toEqual([
      ['Groceries', 2000, 500],
      ['Other', 800, undefined],
    ]);
  });

  it('leaves budgetTotal unset when nothing was paid from a budget', () => {
    const [food] = expenseBreakdownWithBudgets(
      [makeTransaction({ categoryId: 'food', amount: 1000 })],
      categories,
    );
    expect(food!.budgetTotal).toBeUndefined();
    expect(food!.slices[0]!.budgetTotal).toBeUndefined();
  });

  it('ignores income, fills and withdrawals', () => {
    const groups = expenseBreakdownWithBudgets(
      [
        makeTransaction({ id: 'a', type: 'income', categoryId: 'food', amount: 9000 }),
        makeTransaction({ id: 'b', type: 'allocation', categoryId: null, amount: 9000, budgetId: 'b1' }),
        makeTransaction({ id: 'c', type: 'withdrawal', categoryId: null, amount: 9000, budgetId: 'b1' }),
        makeTransaction({ id: 'd', categoryId: 'food', amount: 1000 }),
      ],
      categories,
    );
    expect(groups.map((g) => [g.categoryName, g.total])).toEqual([['Food', 1000]]);
  });
});
