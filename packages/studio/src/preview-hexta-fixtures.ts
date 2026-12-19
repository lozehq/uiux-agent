import type { ReactPreviewFixture } from './preview-fixtures.js';

// A 256 × 160 indexed PNG keeps the cropper's image and dimensions local.
const lake = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAACgCAMAAADUx0IOAAAAFVBMVEWbxM7116R1nJs/cXIzaHhUj5ckU1383GT4AAACZ0lEQVR42u3Z2VbjMBREUUlF6/8/uXvBA3SwHM2D7zmPZHBqE1iO4xwRERERERERERERERFtnf/O+HyTBN7bFvDetoD3tgW8ty3gvXEB6wDeGxcAAAAAAAAAAAAAAIBzYT4M8XmYKyJcE+OqKNfF+WrE5nwiIqIeBev7g/X9wfr+cHvjzx66P+Rsf6hDYlDI6EH7Q8X8ZyhczQgVnb4/NO7fgUH/Vbg/9Ji/0kEXlewPHefPl1Cq/P1hyP45ELord38YOX+sg96UDxDmNHf+DcHrywrzmjo/JfD6msLkJu6/JAirAdoJVNLbM/0FAI0GUovAJgD1BCrv/mx/FUAlgdQkEHYCqCGQmgTCZgClBKovfb67FiBM2v8lsCNAPoEaS53xLQfIJFB7iaMnb9lKQBol4G5wtiFQp9IAywlmzL+e6bS7gDRUwL37J7GYQN1LA2wooBGlAVYTTJn/OtNpVwGNLAmwy5+BRpcEGEuQcWI2Y/3P4zvNEch7P2puCQBNXb+4SwBZWf/5KVFjBaQjAToR6ICchglIRwPIxv4bAFmY/w/gw3gAAAAAAL/7U1bja1h6NN4BAAAAAAAAAAAAAACcc/ba9Wi8AwAAAAAAAAAAAAAAAACARxbf5GI0uvwb4Ct7018AShT2vRoQi3O/fmLjF38DcKJCrM8lbzEw/h7gCITYnHt7jwePzwPY0iB2y+Xe8ZHrSwA2MYi9c4X3f9b6CoBlCHFQru5hD1lfDzARIY7NtT387PEdAAYaxDm5Pk9z5viOAB0R4txc5+c7afsQgEqGuCw38sm3Xj4D4IQAAAAAAEz3F/sPVIwHhy1vAAAAAElFTkSuQmCC';

export const hextaPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  'hextaui/ui-sdk-color-picker': {
    exportName: 'ColorPicker',
    props: { 'aria-label': 'Accent color', defaultValue: '#6366f1' },
    render: `<Component {...props}>
      <TargetMod.ColorPickerArea />
      <TargetMod.ColorPickerSlider channel="hue" />
      <div className="flex items-center gap-2">
        <TargetMod.ColorPickerSwatch /><TargetMod.ColorPickerInput aria-label="Hex color" />
      </div>
      <TargetMod.ColorPickerSwatches aria-label="Accent presets">
        {['#6366f1', '#14b8a6', '#f97316', '#ec4899'].map(color => <TargetMod.ColorPickerSwatchItem key={color} value={color} />)}
      </TargetMod.ColorPickerSwatches>
    </Component>`,
  },
  'hextaui/ui-sdk-date-input': {
    exportName: 'DateInput',
    props: { 'aria-label': 'Birthday', name: 'birthday', defaultValue: '2000-05-17', className: 'max-w-44' },
  },
  'hextaui/ui-sdk-date-picker': {
    exportName: 'DatePicker',
    props: { defaultValue: '2026-11-20', className: 'max-w-56' },
    render: `<Component {...props}>
      <TargetMod.DatePickerControl>
        <TargetMod.DatePickerInput aria-label="Due date" /><TargetMod.DatePickerClear /><TargetMod.DatePickerTrigger />
      </TargetMod.DatePickerControl>
      <TargetMod.DatePickerHint /><TargetMod.DatePickerContent />
    </Component>`,
  },
  'hextaui/ui-sdk-image-cropper': {
    exportName: 'ImageCropper',
    props: { 'aria-label': 'Crop landscape', src: lake, aspectRatio: 4 / 3, minWidth: 48, minHeight: 36, className: 'max-w-sm' },
    render: `<Component {...props}>
      <TargetMod.ImageCropperViewport>
        <TargetMod.ImageCropperImage alt="Sun over a mountain lake" />
        <TargetMod.ImageCropperSelection><TargetMod.ImageCropperGrid /><TargetMod.ImageCropperHandles /></TargetMod.ImageCropperSelection>
      </TargetMod.ImageCropperViewport>
      <div className="flex gap-2"><TargetMod.ImageCropperRotate /><TargetMod.ImageCropperFlip /></div>
    </Component>`,
  },
  'hextaui/ui-sdk-file-input': {
    exportName: 'FileInput',
    props: { multiple: true, accept: '.txt', maxFiles: 3, className: 'max-w-sm' },
    setup: `function SampleFiles({ Component, props }) {
      const [controller] = React.useState(TargetMod.createFileInputController);
      const [initial] = React.useState(() => [new File(['Meeting notes'], 'notes.txt', { type: 'text/plain' })]);
      const next = React.useRef(1);
      function addSample() {
        controller.addFiles([new File(['Review draft'], 'draft-' + next.current++ + '.txt', { type: 'text/plain' })]);
      }
      return <Component {...props} controller={controller} defaultValue={initial}>
        <button type="button" className="self-start rounded-md border px-3 py-1" disabled={props.disabled} onClick={addSample}>Add sample file</button>
        <TargetMod.FileInputRejections />
        <TargetMod.FileInputList aria-label="Sample files"><TargetMod.FileInputItem /></TargetMod.FileInputList>
      </Component>;
    }`,
    render: '<SampleFiles Component={Component} props={props} />',
  },
  'hextaui/ui-sdk-rating': {
    exportName: 'Rating',
    props: { 'aria-label': 'How was your stay?', defaultValue: 4, size: 'lg' },
    render: '<Component {...props}><TargetMod.RatingItem /></Component>',
  },
  'hextaui/ui-sdk-password-input': {
    exportName: 'PasswordInput',
    props: { autoComplete: 'off', className: 'max-w-64' },
    render: `<Component {...props}>
      <TargetMod.PasswordInputGroup><TargetMod.PasswordInputControl aria-label="Sample password" /><TargetMod.PasswordInputToggle /></TargetMod.PasswordInputGroup>
      <TargetMod.PasswordInputCapsLock />
    </Component>`,
  },
  'hextaui/ui-sdk-number-input': {
    exportName: 'NumberInput',
    props: { defaultValue: 1, min: 1, max: 99, className: 'max-w-36' },
    render: `<Component {...props}>
      <TargetMod.NumberInputScrubArea pixelsPerStep={6}><label htmlFor="hexta-quantity">Quantity</label><TargetMod.NumberInputScrubAreaCursor /></TargetMod.NumberInputScrubArea>
      <TargetMod.NumberInputGroup><TargetMod.NumberInputDecrement /><TargetMod.NumberInputControl id="hexta-quantity" /><TargetMod.NumberInputIncrement /></TargetMod.NumberInputGroup>
    </Component>`,
  },
  'hextaui/ui-sdk-segmented-control': {
    exportName: 'SegmentedControl',
    props: { 'aria-label': 'View', defaultValue: 'list' },
    render: `<Component {...props}>
      <TargetMod.SegmentedControlItem value="list">List</TargetMod.SegmentedControlItem>
      <TargetMod.SegmentedControlItem value="grid">Grid</TargetMod.SegmentedControlItem>
      <TargetMod.SegmentedControlItem value="board">Board</TargetMod.SegmentedControlItem>
    </Component>`,
  },
  'hextaui/ui-sdk-timeline': {
    exportName: 'Timeline',
    props: { 'aria-label': 'Deployment activity', className: 'w-full max-w-sm' },
    setup: `const events = [
      { title: 'Deployed to production', time: '14:32', description: 'Version 2.4.1 is live.' },
      { title: 'Checks passed', time: '14:20', description: 'All 312 tests passed.' },
      { title: 'Pull request merged', time: '13:58', description: 'Search caching landed in main.' },
    ];`,
    render: `<Component {...props}>{events.map(event => <TargetMod.TimelineItem key={event.title}>
      <TargetMod.TimelineMarker /><TargetMod.TimelineConnector />
      <TargetMod.TimelineTitle>{event.title}</TargetMod.TimelineTitle>
      <TargetMod.TimelineTime dateTime={event.time}>{event.time}</TargetMod.TimelineTime>
      <TargetMod.TimelineDescription>{event.description}</TargetMod.TimelineDescription>
    </TargetMod.TimelineItem>)}</Component>`,
  },
  'hextaui/ui-sdk-token-input': {
    exportName: 'TokenInput',
    props: { defaultValue: ['Thanks ', { type: 'mention', value: 'ines', label: 'Inès Moreau' }, ', can you pair with '] },
    setup: `const triggers = [{ char: '@', type: 'mention', items: [
      { value: 'ines', label: 'Inès Moreau' }, { value: 'kofi', label: 'Kofi Mensah' }, { value: 'wren', label: 'Wren Takahashi' },
    ] }];`,
    render: `<div className="w-full max-w-md"><Component {...props}>
      <TargetMod.TokenInputEditor aria-label="Message" placeholder="Type @ to mention someone" />
      <TargetMod.TriggerMenu triggers={triggers}><TargetMod.TriggerMenuContent>
        <TargetMod.TriggerMenuEmpty>No one matches.</TargetMod.TriggerMenuEmpty>
        <TargetMod.TriggerMenuList>{state => state.items.map(item =>
          <TargetMod.TriggerMenuItem key={item.value} value={item.value} label={item.label}>{item.label}</TargetMod.TriggerMenuItem>
        )}</TargetMod.TriggerMenuList>
      </TargetMod.TriggerMenuContent></TargetMod.TriggerMenu>
    </Component></div>`,
  },
  'hextaui/ui-sdk-time-input': {
    exportName: 'TimeInput',
    props: { 'aria-label': 'Meeting time', defaultValue: '09:30', className: 'max-w-40' },
  },
  'hextaui/ui-sdk-tree': {
    exportName: 'Tree',
    props: {
      'aria-label': 'Project files', className: 'max-w-xs', defaultExpanded: ['app'], defaultValue: 'app/page.tsx',
      items: [
        { value: 'app', label: 'app', children: [{ value: 'app/page.tsx', label: 'page.tsx' }, { value: 'app/layout.tsx', label: 'layout.tsx' }] },
        { value: 'components', label: 'components', children: [{ value: 'components/button.tsx', label: 'button.tsx' }] },
        { value: 'package.json', label: 'package.json' },
      ],
    },
  },
  'hextaui/data-table': {
    exportName: 'DataTable',
    props: { 'aria-label': 'Payments' },
    setup: `const payments = [
      { id: '001', email: 'olivia@example.com', status: 'Paid' },
      { id: '002', email: 'jackson@example.com', status: 'Pending' },
      { id: '003', email: 'sofia@example.com', status: 'Paid' },
      { id: '004', email: 'liam@example.com', status: 'Failed' },
    ];
    const helper = TargetMod.createDataTableColumns();
    const columns = helper.columns([
      helper.display({ id: 'select', enableSorting: false, enableHiding: false,
        header: ({ table }) => <TargetMod.DataTableSelectAll table={table} />,
        cell: ({ row }) => <TargetMod.DataTableSelectRow row={row} /> }),
      helper.accessor('email', { header: ({ column }) => <TargetMod.DataTableColumnHeader column={column} title="Email" /> }),
      helper.accessor('status', { header: 'Status' }),
    ]);
    function Payments({ Component, props }) {
      const table = TargetMod.useDataTable({ data: payments, columns, getRowId: row => row.id,
        initialState: { pagination: { pageIndex: 0, pageSize: 2 } } });
      return <Component {...props} table={table}>
        <TargetMod.DataTableToolbar><TargetMod.DataTableSearch placeholder="Search payments…" /><TargetMod.DataTableViewOptions /></TargetMod.DataTableToolbar>
        <TargetMod.DataTableContent emptyMessage="No matching payments." /><TargetMod.DataTablePagination pageSizes={[2, 4]} />
      </Component>;
    }`,
    render: '<Payments Component={Component} props={props} />',
  },
  'hextaui/input-otp': {
    exportName: 'InputOTP',
    props: { id: 'hexta-code', length: 6, variant: 'separate', animated: true },
    render: `<div className="flex flex-col items-start gap-2">
      <label htmlFor={props.id}>Verification code</label>
      <Component {...props}>
        <TargetMod.InputOTPGroup>{Array.from({ length: Math.ceil(props.length / 2) }, (_, i) => <TargetMod.InputOTPSlot key={i} />)}</TargetMod.InputOTPGroup>
        <TargetMod.InputOTPSeparator />
        <TargetMod.InputOTPGroup>{Array.from({ length: Math.floor(props.length / 2) }, (_, i) => <TargetMod.InputOTPSlot key={i} />)}</TargetMod.InputOTPGroup>
      </Component>
    </div>`,
  },
  'hextaui/resizable': {
    exportName: 'ResizablePanelGroup',
    props: { orientation: 'horizontal' },
    render: `<div className="h-56 w-full max-w-xl overflow-hidden rounded-xl border"><Component {...props}>
      <TargetMod.ResizablePanel defaultSize="35%" minSize="20%"><div className="p-4">Explorer</div></TargetMod.ResizablePanel>
      <TargetMod.ResizableHandle />
      <TargetMod.ResizablePanel minSize="25%"><div className="p-4">Editor</div></TargetMod.ResizablePanel>
    </Component></div>`,
  },
  'hextaui/sidebar': {
    exportName: 'Sidebar',
    props: { collapsible: 'offcanvas' },
    setup: `function Workspace({ Component, props }) {
      const [page, setPage] = React.useState('Home');
      const { setOpenMobile } = TargetMod.useSidebar();
      return <>
        <Component {...props}>
          <TargetMod.SidebarContent><TargetMod.SidebarGroup>
            <TargetMod.SidebarGroupLabel>Workspace</TargetMod.SidebarGroupLabel>
            <TargetMod.SidebarMenu>{['Home', 'Inbox', 'Projects'].map(name => <TargetMod.SidebarMenuItem key={name}>
              <TargetMod.SidebarMenuButton isActive={page === name} onClick={() => { setPage(name); setOpenMobile(false); }}>{name}</TargetMod.SidebarMenuButton>
            </TargetMod.SidebarMenuItem>)}</TargetMod.SidebarMenu>
          </TargetMod.SidebarGroup></TargetMod.SidebarContent><TargetMod.SidebarRail />
        </Component>
        <TargetMod.SidebarInset><header className="flex items-center gap-2 border-b p-3"><TargetMod.SidebarTrigger />{page}</header></TargetMod.SidebarInset>
      </>;
    }`,
    render: `<TargetMod.SidebarProvider className="h-64 min-h-0 w-full overflow-hidden rounded-xl border">
      <Workspace Component={Component} props={props} />
    </TargetMod.SidebarProvider>`,
  },
};
