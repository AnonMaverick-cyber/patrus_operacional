import {z} from 'zod';
const ids=z.array(z.string().max(100)).max(512);
export const towerViewSchema=z.object({
 hidden:ids.default([]),order:ids.default([]),pinned:ids.max(5).default(['trip','priority','status']),
 rightPinned:ids.max(3).default(['totalGeneral']),
 widths:z.record(z.string().max(100),z.number().int().min(70).max(600)).refine(v=>Object.keys(v).length<=512).default({}),
 indicators:ids.max(80).default(['all','critical','transfer','near','yard','scheduling','waiting','unloading','finished','checking','distribution','empty','released']),
 metrics:ids.max(30).default(['trips','criticalTrips','tractor','trailer1','trailer2','volumes','docs','cte','rps','overdue','today','tomorrow']),
 defaultStatuses:ids.max(50).default([]),hideZero:z.boolean().default(true),
 density:z.enum(['ultra','compact','normal','comfortable','large']).default('compact'),
 hideZeroValues:z.boolean().default(true),hideEmptyDates:z.boolean().default(false),showWeekends:z.boolean().default(true),showBeforeAfter:z.boolean().default(true),
 pageSize:z.union([z.literal(8),z.literal(20),z.literal(40),z.literal(50),z.literal(100),z.literal(200)]).default(20),
 sort:z.string().max(100).default('priority'),query:z.string().max(4000).default(''),
 pageTotals:z.boolean().default(false),queryTotals:z.boolean().default(true),refreshSeconds:z.number().int().min(10).max(600).default(60),
 layoutVersion:z.union([z.literal(2),z.literal(3),z.literal(4)]).optional(),
 groupBy:z.enum(['status','priority','branch','line','eta','none']).optional(),
 mode:z.enum(['analytical','operational','monitor']).optional(),
 modules:z.array(z.enum(['status','chart','summary'])).max(3).optional(),
 collapsedModules:z.array(z.enum(['status','chart','summary'])).max(3).optional(),
 hiddenModules:z.array(z.enum(['status','chart','summary'])).max(3).optional(),
 stickyFooter:z.boolean().optional(),
 hideZeroMetrics:z.boolean().optional(),
 defaultPeriod:z.string().max(30).optional(),
 dateGrouping:z.enum(['day','week','month']).optional(),
 showOverdue:z.boolean().optional(),showNoDeadline:z.boolean().optional(),
});
export const towerPreferenceSchema=towerViewSchema.extend({
 filters:z.array(z.object({name:z.string().trim().min(1).max(80),query:z.string().max(4000)})).max(20).default([]),
 views:z.array(z.object({id:z.string().min(1).max(80),name:z.string().trim().min(1).max(80),settings:towerViewSchema})).max(20).default([]),
 defaultView:z.string().max(80).default('operational'),activeView:z.string().max(80).default('operational'),
}).refine(v=>new Set(v.views.map(x=>x.id)).size===v.views.length,'Identificadores de visualizações repetidos.');
