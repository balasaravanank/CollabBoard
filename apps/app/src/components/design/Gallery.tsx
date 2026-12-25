/**
 * The component gallery. Every primitive, every variant, and every state that can be shown without a
 * pointer: disabled, loading, invalid, selected, pressed, empty. If a control is missing a state here,
 * the control is missing it in the app.
 */
import { useState } from "react";
import {
  Avatar,
  AvatarStack,
  Badge,
  Banner,
  Button,
  Checkbox,
  Chip,
  ConnectionPill,
  CursorDot,
  Dialog,
  Divider,
  EmptyState,
  Field,
  IconButton,
  Input,
  Kbd,
  ListItem,
  Menu,
  Popover,
  RadioGroup,
  Row,
  SegmentedControl,
  Select,
  Skeleton,
  SkeletonRows,
  Spinner,
  Switch,
  TabBar,
  TabPanel,
  Table,
  Textarea,
  Tooltip,
  TreeRow,
  useToast,
} from "../ui";

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="gallery-group">
      <header className="gallery-head">
        <h3>{title}</h3>
        {note ? <p>{note}</p> : null}
      </header>
      <div className="gallery-body">{children}</div>
    </section>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="gallery-line">
      <span className="gallery-label">{label}</span>
      <div className="gallery-items">{children}</div>
    </div>
  );
}

export function Gallery() {
  const toast = useToast();
  const [tab, setTab] = useState("general");
  const [segment, setSegment] = useState("grid");
  const [checked, setChecked] = useState(true);
  const [switched, setSwitched] = useState(true);
  const [radio, setRadio] = useState("owner");
  const [dialog, setDialog] = useState(false);
  const [menu, setMenu] = useState(false);
  const [name, setName] = useState("harbor");
  const [email, setEmail] = useState("bala@example");
  const [note, setNote] = useState("");

  return (
    <div className="gallery">
      <Group title="Button" note="Primary is the one action in a view. Danger destroys something. Link reads as text.">
        <Line label="variants">
          <Button variant="primary">Start a conversation</Button>
          <Button variant="secondary">Draw the approval flow</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger">Delete canvas</Button>
          <Button variant="link">Forgot password</Button>
        </Line>
        <Line label="sizes">
          <Button size="sm">Small</Button>
          <Button size="md">Medium</Button>
          <Button size="lg">Large</Button>
        </Line>
        <Line label="states">
          <Button variant="primary" loading>
            Saving
          </Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
          <Button variant="secondary" leadingIcon={<span aria-hidden="true">+</span>}>
            With an icon
          </Button>
          <Button variant="primary" trailingIcon={<span aria-hidden="true">→</span>}>
            Forward
          </Button>
        </Line>
        <Line label="icon button">
          <IconButton icon={<span aria-hidden="true">×</span>} label="Close" />
          <IconButton icon={<span aria-hidden="true">⋯</span>} label="More" variant="secondary" size="md" />
          <IconButton icon={<span aria-hidden="true">★</span>} label="Favourite" pressed />
          <IconButton icon={<span aria-hidden="true">+</span>} label="Add" variant="accent" />
        </Line>
      </Group>

      <Group title="Fields" note="The label, the hint and the error are wired by Field, so no screen can forget them.">
        <div className="gallery-grid">
          <Field label="Canvas name" hint="Shown in the project tree.">
            {(props) => <Input {...props} value={name} onChange={(event) => setName(event.target.value)} />}
          </Field>
          <Field label="Email" error="That does not look like an email address.">
            {(props) => <Input {...props} value={email} onChange={(event) => setEmail(event.target.value)} invalid />}
          </Field>
          <Field label="Workspace" hint="Only an owner can rename it.">
            {(props) => (
              <Select {...props} value="studio" onChange={() => {}} options={[{ value: "studio", label: "Studio" }, { value: "lab", label: "Lab", disabled: true }]} />
            )}
          </Field>
          <Field label="Note" optional>
            {(props) => <Textarea {...props} value={note} onChange={(event) => setNote(event.target.value)} placeholder="What changed, and why" />}
          </Field>
          <Field label="Invite link" hint="Single use, expires in seven days.">
            {(props) => <Input {...props} readOnly value="http://localhost:5199/invite/abc123" trailing="single use" />}
          </Field>
        </div>
        <Line label="choice">
          <Checkbox label="Notify the room" hint="Everyone sees the change as it lands." checked={checked} onChange={(event) => setChecked(event.target.checked)} />
          <Switch label="Studio mode" hint="Diagram jobs run on the room service." checked={switched} onChange={setSwitched} />
          <RadioGroup
            label="Role"
            name="gallery-role"
            value={radio}
            onChange={setRadio}
            options={[
              { value: "owner", label: "Owner", hint: "Can invite, remove and reset passwords." },
              { value: "member", label: "Member", hint: "Draws and talks." },
              { value: "guest", label: "Guest", hint: "Not available yet.", disabled: true },
            ]}
          />
        </Line>
      </Group>

      <Group title="Labels and marks">
        <Line label="badge">
          <Badge>Neutral</Badge>
          <Badge tone="accent">Owner</Badge>
          <Badge tone="success">Committed</Badge>
          <Badge tone="warning">Stale</Badge>
          <Badge tone="danger">Failed</Badge>
        </Line>
        <Line label="chip">
          <Chip>diagram</Chip>
          <Chip onRemove={() => {}}>mermaid</Chip>
          <Chip onClick={() => {}} pressed>
            filtered
          </Chip>
        </Line>
        <Line label="avatar">
          <Avatar name="Bala" size="xs" />
          <Avatar name="Friend" size="sm" />
          <Avatar name="Third" size="md" />
          <AvatarStack people={[{ name: "Bala" }, { name: "Friend" }, { name: "Third" }, { name: "Fourth" }, { name: "Fifth" }]} />
          <CursorDot colour="var(--presence-3)" label="Bala's cursor" />
        </Line>
        <Line label="keys">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
          <span className="gallery-muted">
            Press <Kbd>Esc</Kbd> to close
          </span>
        </Line>
        <Line label="divider">
          <Divider />
          <Divider vertical />
        </Line>
      </Group>

      <Group title="Navigation">
        <div className="gallery-stack">
          <TabBar
            label="Settings sections"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "general", label: "General" },
              { id: "members", label: "Members", badge: "4" },
              { id: "danger", label: "Danger" },
            ]}
          />
          <TabPanel id={tab} active>
            <p className="gallery-muted">The panel for {tab}.</p>
          </TabPanel>
          <SegmentedControl
            label="Layout"
            value={segment}
            onChange={setSegment}
            options={[
              { value: "grid", label: "Grid" },
              { value: "list", label: "List" },
            ]}
          />
          <div className="gallery-items">
            <ConnectionPill tone="live" label="Live · 2" />
            <ConnectionPill tone="waiting" label="Connecting" />
            <ConnectionPill tone="down" label="Relay down" />
            <ConnectionPill tone="local" label="Local only" />
          </div>
        </div>
      </Group>

      <Group title="Rows" note="A row is a place, a person or a setting. It is a button only when it leads somewhere.">
        <div className="gallery-stack">
          <Row label="Workspace name" description="Studio" trailing={<Button size="sm" variant="secondary">Rename</Button>} />
          <Row label="Delete this workspace" description="Every canvas and conversation goes with it." tone="danger" trailing={<Button size="sm" variant="danger">Delete</Button>} />
          <ListItem title="harbor" subtitle="1 project · 2 canvases" meta="main" onSelect={() => {}} />
          <ListItem title="A quiet row" subtitle="No action, so no tab stop." />
          <div className="gallery-tree">
            <TreeRow label="harbor" depth={0} hasChildren expanded onSelect={() => {}} />
            <TreeRow label="Canvases" depth={1} hasChildren expanded count={2} onSelect={() => {}} />
            <TreeRow label="Onboarding flow" depth={2} selected onSelect={() => {}} />
          </div>
        </div>
      </Group>

      <Group title="Overlays">
        <Line label="popover">
          <Popover
            label="Filter"
            trigger={({ toggle, open }) => (
              <Button variant="secondary" onClick={toggle} aria-expanded={open}>
                Filter
              </Button>
            )}
          >
            <p className="gallery-muted">Escape and a click outside close this, and focus goes back to the trigger.</p>
          </Popover>
          <Popover
            label="Menu"
            trigger={({ toggle, open }) => (
              <Button variant="ghost" onClick={toggle} aria-expanded={open}>
                Menu
              </Button>
            )}
          >
            {menu ? null : null}
            <Menu
              label="Canvas actions"
              onClose={() => setMenu(false)}
              items={[
                { id: "rename", label: "Rename", onSelect: () => {} },
                { id: "duplicate", label: "Duplicate", onSelect: () => {} },
                "separator",
                { id: "delete", label: "Delete", danger: true, onSelect: () => {} },
                { id: "export", label: "Export", hint: "coming soon", disabled: true, onSelect: () => {} },
              ]}
            />
          </Popover>
          <Tooltip label="Tooltips carry a hint, never the only copy of a fact.">
            <Button variant="ghost">Hover me</Button>
          </Tooltip>
        </Line>
        <Line label="dialog and toast">
          <Button variant="secondary" onClick={() => setDialog(true)}>
            Open dialog
          </Button>
          <Button variant="secondary" onClick={() => toast.show("Canvas created", "success")}>
            Show a toast
          </Button>
          <Button variant="secondary" onClick={() => toast.show("The relay is unreachable.", "danger")}>
            Show a failure
          </Button>
        </Line>
      </Group>

      <Group title="Messages">
        <div className="gallery-stack">
          <Banner title="Signed in">You are Bala, in Studio.</Banner>
          <Banner tone="success">Invite link copied.</Banner>
          <Banner tone="warning" title="This invite expires in two days">
            Send it to the person who needs it.
          </Banner>
          <Banner tone="danger" title="That email and password do not match an account." action={<Button size="sm">Try again</Button>}>
            Nothing was sent to the server.
          </Banner>
        </div>
      </Group>

      <Group title="Async">
        <Line label="loading">
          <Spinner />
          <Spinner size="sm" label="Loading rows" />
          <Skeleton width={160} height={12} />
          <Skeleton width={90} height={12} />
        </Line>
        <SkeletonRows rows={2} />
        <EmptyState title="No canvases yet" body="A canvas holds the board and the conversation beside it." action={<Button variant="primary">Make the first canvas</Button>} />
      </Group>

      <Group title="Table">
        <Table
          caption="Members of Studio"
          getKey={(row) => row.id}
          rows={[
            { id: "1", name: "Bala", email: "bala@example.com", role: "Owner" },
            { id: "2", name: "Friend", email: "friend@example.com", role: "Member" },
          ]}
          columns={[
            { key: "name", header: "Name", render: (row) => row.name },
            { key: "email", header: "Email", render: (row) => row.email },
            { key: "role", header: "Role", align: "end", render: (row) => row.role },
          ]}
        />
      </Group>

      {dialog ? (
        <Dialog
          title="New canvas"
          description="A canvas holds the board and the conversation beside it."
          onClose={() => setDialog(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setDialog(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => setDialog(false)}>
                Create canvas
              </Button>
            </>
          }
        >
          <Field label="Canvas name">
            {(props) => <Input {...props} placeholder="Onboarding flow" autoFocus />}
          </Field>
        </Dialog>
      ) : null}
    </div>
  );
}
