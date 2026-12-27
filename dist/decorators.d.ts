import type { ModelClass } from './base_model.js';
import type { ColumnOptions, RelationOptions } from './types.js';
type FieldDecorator = (value: undefined, context: ClassFieldDecoratorContext) => void;
export declare const column: (options?: ColumnOptions) => FieldDecorator;
export declare const relation: (model: () => ModelClass, options?: RelationOptions) => FieldDecorator;
export declare const localModel: <Model extends ModelClass>(model: Model, context: ClassDecoratorContext) => Model;
export {};
