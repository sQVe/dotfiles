-- Ignores accidental touchpad touches while typing, and keeps tap-to-click.
--
-- libinput's own disable-while-typing (dwt) wakes the touchpad 200-500 ms after
-- the last key and lets physical presses through. This plugin marks a touch as
-- a palm if it begins soon after a key press, or rests on the touchpad when a
-- key is pressed. libinput ignores a palm until it lifts.
--
-- libinput reads plugins once, so log in again after a change.

--# selene: allow(undefined_variable)

-- How long the touchpad stays paused after the last key press.
local PAUSE_MS = 700

-- A touch that has never been this far from where it began is resting.
local RESTING_MM = 8

local TOOL_FINGER = 0
local TOOL_PALM = 2

-- Keys pressed together with these are shortcuts, not typing. AltGr is left out
-- because it types characters such as @ and {.
local SHORTCUT_MODIFIERS = {
  [evdev.KEY_LEFTCTRL] = true,
  [evdev.KEY_RIGHTCTRL] = true,
  [evdev.KEY_LEFTALT] = true,
  [evdev.KEY_LEFTMETA] = true,
  [evdev.KEY_RIGHTMETA] = true,
}

local NOT_TYPING = {
  [evdev.KEY_LEFTSHIFT] = true,
  [evdev.KEY_RIGHTSHIFT] = true,
  [evdev.KEY_KPASTERISK] = true,
}

local last_typed = nil

-- The letter block lies between Esc and F1. Caps Lock is part of it and counts
-- as typing, because niri maps it to Backspace. KEY_102ND is the <> key.
local function is_typing_key(usage)
  local in_letter_block = usage > evdev.KEY_ESC and usage < evdev.KEY_F1

  return (in_letter_block or usage == evdev.KEY_102ND)
    and not SHORTCUT_MODIFIERS[usage]
    and not NOT_TYPING[usage]
end

local function watch_keyboard(keyboard)
  local held = {}
  local is_typing = false

  keyboard:connect('evdev-frame', function(_, frame, timestamp)
    for _, event in ipairs(frame) do
      if SHORTCUT_MODIFIERS[event.usage] then
        held[event.usage] = event.value ~= 0 or nil
      elseif event.value ~= 0 and is_typing_key(event.usage) then
        -- A repeat (2) counts only if its press (1) did.
        if event.value == 1 then
          is_typing = next(held) == nil
        end

        if is_typing then
          last_typed = timestamp
        end
      end
    end
  end)
end

local function units_per_mm(axis)
  return axis.resolution > 0 and axis.resolution or 1
end

local function watch_touchpad(touchpad)
  local axes = touchpad:absinfos()
  local x_per_mm = units_per_mm(axes[evdev.ABS_MT_POSITION_X])
  local y_per_mm = units_per_mm(axes[evdev.ABS_MT_POSITION_Y])

  local touches = {}
  local slot = 0
  local handled_typing = nil
  local button_down = false

  local function has_moved(touch)
    local x = (touch.x - touch.start_x) / x_per_mm
    local y = (touch.y - touch.start_y) / y_per_mm

    return x * x + y * y >= RESTING_MM * RESTING_MM
  end

  -- Uses a frame of its own, because libinput can lose the next tap if a touch
  -- becomes a palm in the frame that lifts it.
  local function block_resting_touches()
    local palms = {}

    for index, touch in pairs(touches) do
      if touch.active and not touch.moved and not touch.blocked then
        touch.blocked = true
        table.insert(palms, { usage = evdev.ABS_MT_SLOT, value = index })
        table.insert(
          palms,
          { usage = evdev.ABS_MT_TOOL_TYPE, value = TOOL_PALM }
        )
      end
    end

    if #palms > 0 then
      table.insert(palms, { usage = evdev.ABS_MT_SLOT, value = slot })
      touchpad:prepend_frame(palms)
    end
  end

  -- True when touches are down and all of them are blocked.
  local function only_blocked_touches()
    local any = false

    for _, touch in pairs(touches) do
      if touch.active then
        if not touch.blocked then
          return false
        end
        any = true
      end
    end

    return any
  end

  touchpad:connect('evdev-frame', function(_, frame, timestamp)
    if handled_typing ~= last_typed then
      handled_typing = last_typed

      -- A held button means a drag, not a resting palm.
      if not button_down then
        block_resting_touches()
      end
    end

    local result = {}

    for _, event in ipairs(frame) do
      if event.usage == evdev.ABS_MT_SLOT then
        slot = event.value
      end

      touches[slot] = touches[slot] or { x = 0, y = 0, tool = TOOL_FINGER }

      local touch = touches[slot]
      local keep = true

      if event.usage == evdev.ABS_MT_TRACKING_ID then
        touch.active = event.value ~= -1
        touch.began = touch.active

        if touch.began then
          touch.blocked = last_typed ~= nil
            and timestamp - last_typed < PAUSE_MS * 1000
          -- The kernel sends the tool only when it changes, so replace the one
          -- libinput kept from the last touch in this slot.
          table.insert(result, event)
          event = {
            usage = evdev.ABS_MT_TOOL_TYPE,
            value = touch.blocked and TOOL_PALM or touch.tool,
          }
        end
      elseif event.usage == evdev.ABS_MT_POSITION_X then
        touch.x = event.value
      elseif event.usage == evdev.ABS_MT_POSITION_Y then
        touch.y = event.value
      elseif event.usage == evdev.ABS_MT_TOOL_TYPE then
        touch.tool = event.value
        keep = not (touch.active and touch.blocked)
      elseif event.usage == evdev.BTN_LEFT then
        -- Drop the release of a dropped press too, so they stay in pairs.
        if event.value ~= 0 then
          button_down = not only_blocked_touches()
          keep = button_down
        else
          keep = button_down
          button_down = false
        end
      end

      if keep then
        table.insert(result, event)
      end
    end

    -- The position can come after the touch begins, so read the whole frame.
    for _, touch in pairs(touches) do
      if touch.began then
        touch.began = false
        touch.moved = false
        touch.start_x, touch.start_y = touch.x, touch.y
      elseif touch.active then
        touch.moved = touch.moved or has_moved(touch)
      end
    end

    return result
  end)
end

libinput:register({ 1 })

libinput:connect('new-evdev-device', function(device)
  local properties = device:udev_properties()

  if properties.ID_INPUT_TOUCHPAD then
    local usages = device:usages()

    if usages[evdev.ABS_MT_SLOT] and usages[evdev.ABS_MT_TOOL_TYPE] then
      libinput:log_info('Ignoring touches while typing: ' .. device:name())
      watch_touchpad(device)
    end
  elseif properties.ID_INPUT_KEYBOARD then
    watch_keyboard(device)
  end
end)
