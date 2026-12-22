import { Head, router, useForm } from '@inertiajs/react';
import {
    Download,
    Eye,
    EyeOff,
    FolderPlus,
    Pencil,
    Plus,
    Search,
    Trash2,
    Upload,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

type Question = { id: number; text: string; active: boolean; asked: number };
type Topic = { id: number; key: string; title: string; questions: Question[] };
type Props = { topics: Topic[]; maxRows: number };

const PREFIX = 'Who’s most likely to';
const keep = { preserveScroll: true, preserveState: true } as const;

function TopicSelect({
    topics,
    value,
    onChange,
    empty,
}: {
    topics: Topic[];
    value: number | '';
    onChange: (id: number | '') => void;
    empty?: string;
}) {
    return (
        <select
            value={value}
            onChange={(e) =>
                onChange(e.target.value ? Number(e.target.value) : '')
            }
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        >
            {empty !== undefined && <option value="">{empty}</option>}
            {topics.map((t) => (
                <option key={t.id} value={t.id}>
                    {t.title}
                </option>
            ))}
        </select>
    );
}

function AddQuestion({ topic }: { topic: Topic }) {
    const form = useForm({ likely_topic_id: topic.id, text: '' });

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                form.post('/admin/games/questions', {
                    ...keep,
                    onSuccess: () => form.reset('text'),
                });
            }}
            className="mt-2"
        >
            <div className="flex items-center gap-2">
                <span className="hidden shrink-0 text-sm text-muted-foreground sm:inline">
                    {PREFIX}
                </span>
                <Input
                    value={form.data.text}
                    onChange={(e) => form.setData('text', e.target.value)}
                    placeholder="add a question…"
                    maxLength={250}
                />
                <Button
                    type="submit"
                    size="sm"
                    disabled={form.processing || !form.data.text.trim()}
                >
                    <Plus className="size-4" /> Add
                </Button>
            </div>
            {form.errors.text && (
                <p className="mt-1 text-xs text-destructive">
                    {form.errors.text}
                </p>
            )}
        </form>
    );
}

function EditQuestion({
    question,
    topicId,
    topics,
    onClose,
}: {
    question: Question;
    topicId: number;
    topics: Topic[];
    onClose: () => void;
}) {
    const form = useForm({ text: question.text, likely_topic_id: topicId });

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Edit question</DialogTitle>
                    <DialogDescription>
                        Games that are already showing it keep the old wording.
                    </DialogDescription>
                </DialogHeader>
                <form
                    id="edit-question"
                    onSubmit={(e) => {
                        e.preventDefault();
                        form.put(`/admin/games/questions/${question.id}`, {
                            ...keep,
                            onSuccess: onClose,
                        });
                    }}
                    className="space-y-3"
                >
                    <label className="block space-y-1 text-sm">
                        <span className="text-muted-foreground">{PREFIX}</span>
                        <Input
                            autoFocus
                            value={form.data.text}
                            onChange={(e) =>
                                form.setData('text', e.target.value)
                            }
                            maxLength={250}
                        />
                        {form.errors.text && (
                            <span className="text-xs text-destructive">
                                {form.errors.text}
                            </span>
                        )}
                    </label>
                    <label className="block space-y-1 text-sm">
                        <span className="text-muted-foreground">Topic</span>
                        <TopicSelect
                            topics={topics}
                            value={form.data.likely_topic_id}
                            onChange={(id) =>
                                id !== '' && form.setData('likely_topic_id', id)
                            }
                        />
                    </label>
                </form>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        type="submit"
                        form="edit-question"
                        disabled={form.processing}
                    >
                        Save
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function UploadBatch({
    topics,
    maxRows,
    onClose,
}: {
    topics: Topic[];
    maxRows: number;
    onClose: () => void;
}) {
    const form = useForm<{
        file: File | null;
        text: string;
        likely_topic_id: number | '';
    }>({ file: null, text: '', likely_topic_id: '' });
    const error =
        form.errors.file ?? form.errors.text ?? form.errors.likely_topic_id;

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Upload a batch of questions</DialogTitle>
                    <DialogDescription>
                        A CSV file (from Excel or Google Sheets) or pasted
                        lines, one question per row, up to {maxRows} at a time.
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-1 rounded-md bg-muted/60 p-3 text-xs">
                    <p className="font-medium">Format: topic, question</p>
                    <pre className="font-mono whitespace-pre-wrap text-muted-foreground">
                        {
                            'At work, forget their lunch in the office fridge?\nRoad trips, pack snacks for the whole team?'
                        }
                    </pre>
                    <p className="text-muted-foreground">
                        New topics are made for you. “Who’s most likely to” at
                        the start is optional. A row with only a question goes
                        into the topic you pick below. Questions already on the
                        list are skipped.{' '}
                        <a
                            href="/admin/games/export"
                            className="underline underline-offset-2"
                        >
                            Download a template
                        </a>
                    </p>
                </div>
                <form
                    id="upload-batch"
                    onSubmit={(e) => {
                        e.preventDefault();
                        form.post('/admin/games/import', {
                            ...keep,
                            forceFormData: true,
                            onSuccess: onClose,
                        });
                    }}
                    className="space-y-3"
                >
                    <label className="block space-y-1 text-sm">
                        <span className="text-muted-foreground">CSV file</span>
                        <Input
                            type="file"
                            accept=".csv,.txt,text/csv,text/plain"
                            onChange={(e) =>
                                form.setData(
                                    'file',
                                    e.target.files?.[0] ?? null,
                                )
                            }
                        />
                    </label>
                    <label className="block space-y-1 text-sm">
                        <span className="text-muted-foreground">
                            …or paste questions
                        </span>
                        <textarea
                            value={form.data.text}
                            onChange={(e) =>
                                form.setData('text', e.target.value)
                            }
                            disabled={!!form.data.file}
                            rows={6}
                            placeholder={
                                'Just for fun, win a karaoke contest?\nsing in the car on the way to work?'
                            }
                            className="w-full rounded-md border bg-background px-3 py-2 text-sm disabled:opacity-50"
                        />
                    </label>
                    <label className="block space-y-1 text-sm">
                        <span className="text-muted-foreground">
                            Topic for rows without one
                        </span>
                        <TopicSelect
                            topics={topics}
                            value={form.data.likely_topic_id}
                            onChange={(id) =>
                                form.setData('likely_topic_id', id)
                            }
                            empty="None (every row names its topic)"
                        />
                    </label>
                    {error && (
                        <p className="text-sm text-destructive">{error}</p>
                    )}
                </form>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        type="submit"
                        form="upload-batch"
                        disabled={
                            form.processing ||
                            (!form.data.file && !form.data.text.trim())
                        }
                    >
                        <Upload className="size-4" />
                        {form.processing ? 'Uploading…' : 'Upload'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function TopicPanel({
    topic,
    topics,
    filter,
}: {
    topic: Topic;
    topics: Topic[];
    filter: string;
}) {
    const [editing, setEditing] = useState<Question | null>(null);
    const shown = filter
        ? topic.questions.filter((q) => q.text.toLowerCase().includes(filter))
        : topic.questions;
    const on = topic.questions.filter((q) => q.active).length;

    if (filter && !shown.length) {
        return null;
    }

    const rename = () => {
        const title = window.prompt('Topic name', topic.title)?.trim();

        if (title && title !== topic.title) {
            router.put(`/admin/games/topics/${topic.id}`, { title }, keep);
        }
    };

    const remove = () => {
        if (
            window.confirm(
                `Delete the topic “${topic.title}” and its ${topic.questions.length} question(s)?`,
            )
        ) {
            router.delete(`/admin/games/topics/${topic.id}`, keep);
        }
    };

    return (
        <Panel
            title={
                <span>
                    {topic.title}{' '}
                    <span className="text-xs font-normal text-muted-foreground">
                        {on} in play
                        {on !== topic.questions.length &&
                            ` · ${topic.questions.length - on} off`}
                    </span>
                </span>
            }
            action={
                <div className="flex gap-1">
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Rename topic"
                        onClick={rename}
                    >
                        <Pencil className="size-4" />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Delete topic"
                        onClick={remove}
                    >
                        <Trash2 className="size-4" />
                    </Button>
                </div>
            }
        >
            <ul className="divide-y">
                {shown.map((q) => (
                    <li
                        key={q.id}
                        className={`flex items-center gap-2 py-2 text-sm ${q.active ? '' : 'opacity-50'}`}
                    >
                        <div className="min-w-0 flex-1">
                            <p>
                                <span className="text-muted-foreground">
                                    {PREFIX}{' '}
                                </span>
                                {q.text}
                            </p>
                            <p className="text-xs text-muted-foreground">
                                {q.asked
                                    ? `Asked ${q.asked}×`
                                    : 'Not asked yet'}
                                {!q.active && ' · turned off'}
                            </p>
                        </div>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label={q.active ? 'Turn off' : 'Turn back on'}
                            title={
                                q.active
                                    ? 'Turn off (stop asking it)'
                                    : 'Turn back on'
                            }
                            onClick={() =>
                                router.put(
                                    `/admin/games/questions/${q.id}`,
                                    { active: !q.active },
                                    keep,
                                )
                            }
                        >
                            {q.active ? (
                                <Eye className="size-4" />
                            ) : (
                                <EyeOff className="size-4" />
                            )}
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Edit"
                            onClick={() => setEditing(q)}
                        >
                            <Pencil className="size-4" />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Delete"
                            onClick={() =>
                                window.confirm(
                                    `Delete “${PREFIX} ${q.text}”?`,
                                ) &&
                                router.delete(
                                    `/admin/games/questions/${q.id}`,
                                    keep,
                                )
                            }
                        >
                            <Trash2 className="size-4" />
                        </Button>
                    </li>
                ))}
                {!topic.questions.length && (
                    <li className="py-2 text-sm text-muted-foreground">
                        No questions in this topic yet.
                    </li>
                )}
            </ul>
            {!filter && <AddQuestion topic={topic} />}
            {editing && (
                <EditQuestion
                    question={editing}
                    topicId={topic.id}
                    topics={topics}
                    onClose={() => setEditing(null)}
                />
            )}
        </Panel>
    );
}

export default function GameQuestions({ topics, maxRows }: Props) {
    const [search, setSearch] = useState('');
    const [uploading, setUploading] = useState(false);
    const filter = search.trim().toLowerCase();
    const totals = useMemo(() => {
        const all = topics.flatMap((t) => t.questions);

        return { all: all.length, on: all.filter((q) => q.active).length };
    }, [topics]);

    const addTopic = () => {
        const title = window.prompt('New topic name')?.trim();

        if (title) {
            router.post('/admin/games/topics', { title }, keep);
        }
    };

    return (
        <>
            <Head title="Game questions" />
            <PageShell className="mx-0 max-w-none p-0 md:p-0">
                <PageHeader
                    title="Game questions"
                    description={`“Who’s most likely to…” questions by topic: ${totals.on} in play of ${totals.all}. Turned-off questions stay here but aren’t asked.`}
                    actions={
                        <div className="flex flex-wrap gap-2">
                            <Button onClick={() => setUploading(true)}>
                                <Upload className="size-4" /> Upload batch
                            </Button>
                            <Button variant="outline" onClick={addTopic}>
                                <FolderPlus className="size-4" /> New topic
                            </Button>
                            <Button variant="outline" asChild>
                                <a href="/admin/games/export?all=1">
                                    <Download className="size-4" /> Download all
                                </a>
                            </Button>
                        </div>
                    }
                />
                <div className="relative mb-4">
                    <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search questions"
                        className="pl-9"
                    />
                </div>
                <div className="space-y-4">
                    {topics.map((t) => (
                        <TopicPanel
                            key={t.id}
                            topic={t}
                            topics={topics}
                            filter={filter}
                        />
                    ))}
                    {!topics.length && (
                        <Panel>
                            <p className="text-sm text-muted-foreground">
                                No topics yet. Upload a batch or add a topic to
                                get started.
                            </p>
                        </Panel>
                    )}
                </div>
            </PageShell>
            {uploading && (
                <UploadBatch
                    topics={topics}
                    maxRows={maxRows}
                    onClose={() => setUploading(false)}
                />
            )}
        </>
    );
}

GameQuestions.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings/profile' },
        { title: 'Game questions', href: '/admin/games' },
    ],
};
