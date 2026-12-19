import { render } from '@testing-library/react';

import {
  AIGeneratingState,
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  Card,
  CardTitle,
  Checkbox,
  ConfidenceIndicator,
  EmptyState,
  Icon,
  Input,
  Label,
  MetricCard,
  Select,
  SelectTrigger,
  SelectValue,
  StatusChip,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '../src';
import { axeViolations } from './axe';

describe('static components have no WCAG A/AA violations', () => {
  it('buttons, badges and status', async () => {
    render(
      <main>
        <Button>Save</Button>
        <Button variant="danger" loading>
          Deleting
        </Button>
        <Button size="icon" aria-label="Add">
          <Icon name="add" />
        </Button>
        <Badge variant="warning" dot>
          At risk
        </Badge>
        <StatusChip status="done" statuses={[{ key: 'done', label: 'Done', tone: 'success' }]} />
        <ConfidenceIndicator level="low" />
      </main>,
    );
    expect(await axeViolations()).toEqual([]);
  });

  it('form fields with labels, including invalid and disabled', async () => {
    render(
      <main>
        <Label htmlFor="a">Name</Label>
        <Input id="a" />
        <Label htmlFor="b">Email</Label>
        <Input id="b" aria-invalid aria-describedby="b-err" />
        <p id="b-err">Enter a valid email.</p>
        <Label htmlFor="c">Notes</Label>
        <Textarea id="c" disabled />
        <Checkbox id="d" />
        <Label htmlFor="d">Agree</Label>
        <Switch id="e" />
        <Label htmlFor="e">Notify</Label>
        <Label htmlFor="f">Priority</Label>
        <Select>
          <SelectTrigger id="f">
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
        </Select>
      </main>,
    );
    expect(await axeViolations()).toEqual([]);
  });

  it('table, tabs, cards and patterns', async () => {
    render(
      <main>
        <h1>Gallery</h1>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Task</TableHead>
              <TableHead>Owner</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Draft policy</TableCell>
              <TableCell>
                <Avatar>
                  <AvatarFallback>AM</AvatarFallback>
                </Avatar>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <Tabs defaultValue="a">
          <TabsList>
            <TabsTrigger value="a">List</TabsTrigger>
            <TabsTrigger value="b">Board</TabsTrigger>
          </TabsList>
          <TabsContent value="a">List view</TabsContent>
          <TabsContent value="b">Board view</TabsContent>
        </Tabs>
        <Card>
          <CardTitle>Card</CardTitle>
        </Card>
        <MetricCard label="Overdue" value="5" icon="schedule" trend="+2" trendPositive={false} />
        <EmptyState icon="inbox" title="Nothing here" description="Add something." />
        <EmptyState title="No goals yet" description="Set one." cta={{ label: 'Add your first goal', onClick: () => undefined }} />
        <AIGeneratingState />
      </main>,
    );
    expect(await axeViolations()).toEqual([]);
  });
});
