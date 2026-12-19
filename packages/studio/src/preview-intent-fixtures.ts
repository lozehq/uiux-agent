import type { ReactPreviewFixture } from './preview-fixtures.js';

// The three Cartesian examples use the same seven-day series. Keep the sample
// stable across remounts while retaining the upstream series keys and labels.
const engagementChartProps = {
  containerHeight: 300,
  dataKey: 'day',
  xAxisProps: { interval: 0 },
  config: {
    likes: { label: 'Likes' },
    comments: { label: 'Comments' },
    shares: { label: 'Shares' },
  },
  data: [
    { day: 'Day 1', likes: 185, comments: 42, shares: 18 },
    { day: 'Day 2', likes: 236, comments: 51, shares: 25 },
    { day: 'Day 3', likes: 212, comments: 36, shares: 22 },
    { day: 'Day 4', likes: 308, comments: 67, shares: 39 },
    { day: 'Day 5', likes: 274, comments: 58, shares: 32 },
    { day: 'Day 6', likes: 346, comments: 84, shares: 47 },
    { day: 'Day 7', likes: 322, comments: 73, shares: 41 },
  ],
};

export const intentPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  'intentui/command-menu': {
    exportName: 'CommandMenu',
    setup: `import { Button } from '@/components/ui/button';
      function CommandMenuExample({ Component, props }) {
        const [isOpen, setOpen] = React.useState(false);
        return <>
          <Button intent="outline" onPress={() => setOpen(true)}>Open commands</Button>
          <Component {...props} isOpen={isOpen} onOpenChange={setOpen}>
            <TargetMod.CommandMenuSearch placeholder="Quick search..." />
            <TargetMod.CommandMenuList aria-label="Pages" onAction={() => setOpen(false)}>
              <TargetMod.CommandMenuItem id="home">Home</TargetMod.CommandMenuItem>
              <TargetMod.CommandMenuItem id="docs">Docs</TargetMod.CommandMenuItem>
              <TargetMod.CommandMenuItem id="components">Components</TargetMod.CommandMenuItem>
            </TargetMod.CommandMenuList>
          </Component>
        </>;
      }`,
    render: `<CommandMenuExample Component={Component} props={props} />`,
  },
  'intentui/dialog': {
    exportName: 'Dialog',
    setup: `import { Button } from '@/components/ui/button';
      import { Label } from '@/components/ui/field';
      import { Input } from '@/components/ui/input';
      import { TextField } from '@/components/ui/text-field';`,
    render: `<TargetMod.DialogTrigger>
      <Button intent="outline">Rename project</Button>
      <Component {...props}>
        <TargetMod.DialogHeader title="Rename project" />
        <TargetMod.DialogBody>
          <TextField name="projectName" defaultValue="Design system"><Label>Project name</Label><Input /></TextField>
        </TargetMod.DialogBody>
        <TargetMod.DialogFooter><TargetMod.DialogClose>Done</TargetMod.DialogClose></TargetMod.DialogFooter>
      </Component>
    </TargetMod.DialogTrigger>`,
  },
  'intentui/field': {
    exportName: 'Fieldset',
    setup: `import { Form } from 'react-aria-components/Form';
      import { Button } from '@/components/ui/button';
      import { Input } from '@/components/ui/input';
      import { TextField } from '@/components/ui/text-field';`,
    render: `<Form onSubmit={event => event.preventDefault()}>
      <Component {...props}>
        <TargetMod.Legend>Profile information</TargetMod.Legend>
        <TextField name="name" isRequired defaultValue="Alex">
          <TargetMod.Label>Name</TargetMod.Label><Input />
          <TargetMod.Description>Your public display name.</TargetMod.Description><TargetMod.FieldError />
        </TextField>
        <TextField name="email" type="email" isRequired>
          <TargetMod.Label>Email</TargetMod.Label><Input /><TargetMod.FieldError />
        </TextField>
        <div data-slot="control"><Button type="submit">Validate profile</Button></div>
      </Component>
    </Form>`,
  },
  'intentui/popover': {
    exportName: 'Popover',
    props: { 'aria-label': 'Project details' },
    setup: `import { Button } from '@/components/ui/button';`,
    render: `<TargetMod.PopoverTrigger>
      <Button intent="outline">Project details</Button>
      <Component {...props}>
        <TargetMod.PopoverHeader title="Design system" description="Project details" />
        <TargetMod.PopoverBody>Shared components for the dashboard.</TargetMod.PopoverBody>
      </Component>
    </TargetMod.PopoverTrigger>`,
  },
  'intentui/preview': {
    exportName: 'Preview',
    props: { 'aria-label': 'Issue 1842' },
    setup: `import { Link } from '@/components/ui/link';
      import { Text } from '@/components/ui/text';`,
    render: `<div>Deployment is blocked by <TargetMod.PreviewTrigger>
      <Link href="#issue-1842">#1842</Link>
      <Component {...props}>
        <strong>Authentication redirect loop</strong>
        <Text>Users are redirected to the login page after their session expires.</Text>
      </Component>
    </TargetMod.PreviewTrigger>.</div>`,
  },
  'intentui/sheet': {
    exportName: 'Sheet',
    setup: `import { Button } from '@/components/ui/button';
      import { Label } from '@/components/ui/field';
      import { Input } from '@/components/ui/input';
      import { TextField } from '@/components/ui/text-field';`,
    render: `<TargetMod.SheetTrigger>
      <Button intent="outline">Edit settings</Button>
      <Component {...props}>
        <TargetMod.SheetHeader title="User settings" description="Edit your profile details." />
        <TargetMod.SheetBody>
          <TextField name="username" defaultValue="alex"><Label>Username</Label><Input /></TextField>
        </TargetMod.SheetBody>
        <TargetMod.SheetFooter><TargetMod.SheetClose>Done</TargetMod.SheetClose></TargetMod.SheetFooter>
      </Component>
    </TargetMod.SheetTrigger>`,
  },
  'intentui/tooltip': {
    exportName: 'Tooltip',
    setup: `import { Button } from '@/components/ui/button';`,
    render: `<TargetMod.TooltipTrigger>
      <Button intent="outline">Duplicate</Button>
      <Component {...props}>Duplicate the project, including its files and settings.</Component>
    </TargetMod.TooltipTrigger>`,
  },
  'intentui/snippet': {
    exportName: 'Snippet',
    props: { 'aria-label': 'Install React Aria Components' },
    render: `<Component {...props}>
      <TargetMod.SnippetTabsList>
        <TargetMod.SnippetTab id="npm">NPM</TargetMod.SnippetTab>
        <TargetMod.SnippetTab id="pnpm">PNPM</TargetMod.SnippetTab>
        <TargetMod.SnippetTab id="yarn">Yarn</TargetMod.SnippetTab>
      </TargetMod.SnippetTabsList>
      <TargetMod.SnippetTabPanels>
        <TargetMod.SnippetTabPanel id="npm">npm install react-aria-components</TargetMod.SnippetTabPanel>
        <TargetMod.SnippetTabPanel id="pnpm">pnpm add react-aria-components</TargetMod.SnippetTabPanel>
        <TargetMod.SnippetTabPanel id="yarn">yarn add react-aria-components</TargetMod.SnippetTabPanel>
      </TargetMod.SnippetTabPanels>
    </Component>`,
  },
  'intentui/breadcrumbs': {
    exportName: 'Breadcrumbs',
    props: { 'aria-label': 'Breadcrumbs' },
    render: `<Component {...props}>
      <TargetMod.BreadcrumbsItem href="#home">Home</TargetMod.BreadcrumbsItem>
      <TargetMod.BreadcrumbsItem href="#design-system">Design System</TargetMod.BreadcrumbsItem>
      <TargetMod.BreadcrumbsItem>Collections</TargetMod.BreadcrumbsItem>
    </Component>`,
  },
  'intentui/color-swatch-picker': {
    exportName: 'ColorSwatchPicker',
    setup: `import { ColorSwatch } from '@/components/ui/color-swatch';`,
    props: { 'aria-label': 'Pick color', defaultValue: '#0d6efd' },
    render: `<Component {...props}>
      {['#f59e0b', '#84cc16', '#0d6efd', '#ec4899', '#f43f5e'].map(color => (
        <TargetMod.ColorSwatchPickerItem key={color} color={color}>
          <ColorSwatch />
        </TargetMod.ColorSwatchPickerItem>
      ))}
    </Component>`,
  },
  'intentui/grid-list': {
    exportName: 'GridList',
    props: {
      'aria-label': 'Select your favorite bands', selectionMode: 'single', className: 'min-w-64',
      items: [{ id: 'beatles', name: 'The Beatles' }, { id: 'zeppelin', name: 'Led Zeppelin' }, { id: 'floyd', name: 'Pink Floyd' }],
    },
    render: `<Component {...props}>
      {band => <TargetMod.GridListItem id={band.id}>{band.name}</TargetMod.GridListItem>}
    </Component>`,
  },
  'intentui/list-box': {
    exportName: 'ListBox',
    props: {
      'aria-label': 'Bands', selectionMode: 'single', className: 'max-w-2xs',
      items: [{ id: 'nirvana', name: 'Nirvana' }, { id: 'radiohead', name: 'Radiohead' }, { id: 'strokes', name: 'The Strokes' }],
    },
    render: `<Component {...props}>
      {band => <TargetMod.ListBoxItem id={band.id} textValue={band.name}>{band.name}</TargetMod.ListBoxItem>}
    </Component>`,
  },
  'intentui/sidebar': {
    exportName: 'Sidebar',
    props: { collapsible: 'hidden' },
    render: `<TargetMod.SidebarProvider>
      <Component {...props}>
        <TargetMod.SidebarContent>
          <TargetMod.SidebarSectionGroup>
            <TargetMod.SidebarSection label="Store">
              <TargetMod.SidebarItem href="#overview" isCurrent><TargetMod.SidebarLabel>Overview</TargetMod.SidebarLabel></TargetMod.SidebarItem>
              <TargetMod.SidebarItem href="#orders"><TargetMod.SidebarLabel>Orders</TargetMod.SidebarLabel></TargetMod.SidebarItem>
              <TargetMod.SidebarItem href="#products"><TargetMod.SidebarLabel>Products</TargetMod.SidebarLabel></TargetMod.SidebarItem>
            </TargetMod.SidebarSection>
          </TargetMod.SidebarSectionGroup>
        </TargetMod.SidebarContent>
      </Component>
      <TargetMod.SidebarInset>
        <TargetMod.SidebarNav><TargetMod.SidebarTrigger aria-label="Toggle sidebar" />Overview</TargetMod.SidebarNav>
      </TargetMod.SidebarInset>
    </TargetMod.SidebarProvider>`,
  },
  'intentui/tabs': {
    exportName: 'Tabs',
    props: { 'aria-label': 'Recipe App' },
    render: `<Component {...props}>
      <TargetMod.TabList>
        <TargetMod.Tab id="recipes">Recipes</TargetMod.Tab>
        <TargetMod.Tab id="ingredients">Ingredients</TargetMod.Tab>
        <TargetMod.Tab id="videos">Videos</TargetMod.Tab>
      </TargetMod.TabList>
      <TargetMod.TabPanel id="recipes">Browse recipes for all occasions and dietary preferences.</TargetMod.TabPanel>
      <TargetMod.TabPanel id="ingredients">Check the ingredients for your chosen recipes.</TargetMod.TabPanel>
      <TargetMod.TabPanel id="videos">Watch cooking videos to learn new techniques.</TargetMod.TabPanel>
    </Component>`,
  },
  'intentui/tag-group': {
    exportName: 'TagGroup',
    props: { selectionMode: 'multiple' },
    setup: `import { Label } from '@/components/ui/field';`,
    render: `<Component {...props}>
      <Label>Android Brands</Label>
      <TargetMod.TagList>
        <TargetMod.Tag id="samsung">Samsung</TargetMod.Tag>
        <TargetMod.Tag id="oneplus">OnePlus</TargetMod.Tag>
        <TargetMod.Tag id="google">Google</TargetMod.Tag>
        <TargetMod.Tag id="xiaomi">Xiaomi</TargetMod.Tag>
      </TargetMod.TagList>
    </Component>`,
  },
  'intentui/table': {
    exportName: 'Table',
    props: { 'aria-label': 'Products' },
    setup: `const products = [
      { id: '1', name: 'iPhone 13', category: 'Electronics', stock: 150 },
      { id: '2', name: 'Galaxy S21', category: 'Electronics', stock: 200 },
      { id: '3', name: 'MacBook Pro', category: 'Computers', stock: 80 },
    ];`,
    render: `<Component {...props}>
      <TargetMod.TableHeader>
        <TargetMod.TableColumn isRowHeader>Name</TargetMod.TableColumn>
        <TargetMod.TableColumn>Category</TargetMod.TableColumn>
        <TargetMod.TableColumn>Stock</TargetMod.TableColumn>
      </TargetMod.TableHeader>
      <TargetMod.TableBody items={products}>
        {product => <TargetMod.TableRow id={product.id}>
          <TargetMod.TableCell>{product.name}</TargetMod.TableCell>
          <TargetMod.TableCell>{product.category}</TargetMod.TableCell>
          <TargetMod.TableCell>{product.stock}</TargetMod.TableCell>
        </TargetMod.TableRow>}
      </TargetMod.TableBody>
    </Component>`,
  },
  'intentui/calendar': { exportName: 'Calendar', props: { 'aria-label': 'Event date' } },
  'intentui/range-calendar': { exportName: 'RangeCalendar', props: { 'aria-label': 'Date range' } },
  'intentui/multiple-select': {
    exportName: 'MultipleSelect',
    props: { className: 'w-full min-w-2xs max-w-min', defaultValue: [1] },
    setup: `import { Label } from '@/components/ui/field';
      const fruits = [{ id: 1, name: 'Apple' }, { id: 2, name: 'Banana' }, { id: 3, name: 'Cherry' }, { id: 4, name: 'Date' }];`,
    render: `<Component {...props}>
      <Label>Select fruits</Label>
      <TargetMod.MultipleSelectContent items={fruits}>
        {fruit => <TargetMod.MultipleSelectItem id={fruit.id} textValue={fruit.name}>{fruit.name}</TargetMod.MultipleSelectItem>}
      </TargetMod.MultipleSelectContent>
    </Component>`,
  },
  'intentui/select': {
    exportName: 'Select',
    props: { 'aria-label': 'Cocktails', placeholder: 'Choose your cocktail' },
    render: `<Component {...props}>
      <TargetMod.SelectTrigger />
      <TargetMod.SelectContent>
        <TargetMod.SelectItem id="negroni">Negroni</TargetMod.SelectItem>
        <TargetMod.SelectItem id="old-fashioned">Old Fashioned</TargetMod.SelectItem>
        <TargetMod.SelectItem id="margarita">Margarita</TargetMod.SelectItem>
      </TargetMod.SelectContent>
    </Component>`,
  },
  'intentui/checkbox': {
    exportName: 'CheckboxField',
    props: { name: 'notifications' },
    render: `<Component {...props}><TargetMod.Checkbox>Enable notifications</TargetMod.Checkbox></Component>`,
  },
  'intentui/switch': {
    exportName: 'SwitchField',
    props: { name: 'theme' },
    render: `<Component {...props}><TargetMod.Switch>Switch Theme</TargetMod.Switch></Component>`,
  },
  'intentui/disclosure-group': {
    exportName: 'DisclosureGroup',
    props: { defaultExpandedKeys: ['vps'] },
    render: `<Component {...props}>
      <TargetMod.Disclosure id="vps">
        <TargetMod.DisclosureTrigger>What is a VPS?</TargetMod.DisclosureTrigger>
        <TargetMod.DisclosurePanel>A virtual private server provides dedicated resources on a shared server.</TargetMod.DisclosurePanel>
      </TargetMod.Disclosure>
      <TargetMod.Disclosure id="cloud">
        <TargetMod.DisclosureTrigger>What is cloud hosting?</TargetMod.DisclosureTrigger>
        <TargetMod.DisclosurePanel>Cloud hosting distributes work across multiple servers.</TargetMod.DisclosurePanel>
      </TargetMod.Disclosure>
    </Component>`,
  },
  'intentui/color-slider': {
    exportName: 'ColorSlider',
    props: { 'aria-label': 'Hue', channel: 'hue', defaultValue: 'hsl(0, 100%, 50%)', className: 'min-w-56' },
    // The standalone CDN entries each allocate a thumb context. Use the thumb
    // exported alongside the slider, with the Intent ColorThumb styling.
    setup: `import { ColorThumb } from 'react-aria-components/ColorSlider';`,
    render: `<Component {...props}>
      <span aria-hidden="true">Hue</span>
      <TargetMod.ColorSliderOutput />
      <TargetMod.ColorSliderTrack>
        <ColorThumb className="top-[50%] left-[50%] size-6 rounded-full border-2 border-white [box-shadow:0_0_0_1px_black,inset_0_0_0_1px_black] focus-visible:size-8 dragging:bg-muted-foreground dragging:forced-colors:bg-[ButtonBorder] disabled:opacity-50 disabled:forced-colors:border-[GrayText] disabled:forced-colors:bg-[GrayText]" />
      </TargetMod.ColorSliderTrack>
    </Component>`,
  },
  'intentui/color-area': {
    exportName: 'ColorArea',
    props: { 'aria-label': 'Background color', defaultValue: 'hsl(215, 80%, 50%)', colorSpace: 'hsl', xChannel: 'saturation', yChannel: 'lightness' },
  },
  'intentui/color-wheel': {
    exportName: 'ColorWheel',
    props: { 'aria-label': 'Background color', defaultValue: 'hsl(0, 100%, 50%)' },
  },
  'intentui/tree': {
    exportName: 'Tree',
    props: { 'aria-label': 'Company workspace', defaultExpandedKeys: ['departments'] },
    render: `<Component {...props}>
      <TargetMod.TreeItem id="departments" textValue="Departments">
        <TargetMod.TreeContent>Departments</TargetMod.TreeContent>
        <TargetMod.TreeItem id="sales" textValue="Sales"><TargetMod.TreeContent>Sales</TargetMod.TreeContent></TargetMod.TreeItem>
        <TargetMod.TreeItem id="hr" textValue="HR"><TargetMod.TreeContent>HR</TargetMod.TreeContent></TargetMod.TreeItem>
      </TargetMod.TreeItem>
      <TargetMod.TreeItem id="projects" textValue="Projects">
        <TargetMod.TreeContent>Projects</TargetMod.TreeContent>
        <TargetMod.TreeItem id="revamp" textValue="Website revamp"><TargetMod.TreeContent>Website revamp</TargetMod.TreeContent></TargetMod.TreeItem>
      </TargetMod.TreeItem>
    </Component>`,
  },
  'intentui/navbar': {
    exportName: 'Navbar',
    render: `<TargetMod.NavbarProvider>
      <Component {...props}>
        <TargetMod.NavbarSection>
          <TargetMod.NavbarItem href="#home" isCurrent>Home</TargetMod.NavbarItem>
          <TargetMod.NavbarItem href="#shop">Shop</TargetMod.NavbarItem>
          <TargetMod.NavbarItem href="#offers">Offers</TargetMod.NavbarItem>
          <TargetMod.NavbarItem href="#orders">Orders</TargetMod.NavbarItem>
        </TargetMod.NavbarSection>
      </Component>
      <TargetMod.NavbarMobile><TargetMod.NavbarTrigger aria-label="Toggle navigation" />Home</TargetMod.NavbarMobile>
    </TargetMod.NavbarProvider>`,
  },
  'intentui/bar-chart': { exportName: 'BarChart', props: engagementChartProps },
  'intentui/area-chart': { exportName: 'AreaChart', props: engagementChartProps },
  'intentui/line-chart': { exportName: 'LineChart', props: engagementChartProps },
  'intentui/pie-chart': {
    exportName: 'PieChart',
    props: {
      containerHeight: 200,
      dataKey: 'amount',
      nameKey: 'name',
      data: [
        { name: 'Organic', amount: 1240 }, { name: 'Paid', amount: 880 },
        { name: 'Referral', amount: 360 }, { name: 'Social', amount: 220 },
      ],
      config: { Organic: { label: 'Organic' }, Paid: { label: 'Paid' }, Referral: { label: 'Referral' }, Social: { label: 'Social' } },
    },
  },
};
